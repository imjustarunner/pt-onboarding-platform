<template>
  <div class="provider-school-profile">
    <div class="header" data-tour="school-provider-header">
      <button class="btn btn-secondary btn-sm" type="button" @click="backToProviders" data-tour="school-provider-back">← Back</button>
      <button
        class="btn btn-secondary btn-sm"
        type="button"
        @click="toggleClientLabelMode"
        :title="clientLabelMode === 'codes' ? 'Show initials' : 'Show codes'"
        data-tour="school-provider-codes-toggle"
      >
        {{ clientLabelMode === 'codes' ? 'Show initials' : 'Show codes' }}
      </button>
      <div class="spacer" />
    </div>

    <div v-if="loading" class="loading">Loading provider…</div>
    <div v-else-if="error" class="error">{{ error }}</div>
    <div v-else>
      <div class="grid">
        <div class="left">
          <div class="profile-hero" data-tour="school-provider-hero">
            <div class="avatar-lg" aria-hidden="true">
              <img v-if="profilePhotoUrl" :src="profilePhotoUrl" alt="" class="avatar-img" />
              <span v-else>{{ initialsFor(profile) }}</span>
            </div>
            <div class="meta">
              <div class="name-row">
                <div class="name" data-tour="school-provider-name">{{ profile?.first_name }} {{ profile?.last_name }}</div>
                <span v-if="profile?.isOnLeave && profile?.leaveLabel" class="leave-badge" :title="profile.leaveLabel">
                  {{ profile.leaveLabel }}
                </span>
                <div v-if="availabilityBadges.length" class="avail-badges" aria-label="Availability by day">
                  <span
                    v-for="b in availabilityBadges"
                    :key="b.key"
                    class="day-pill"
                    :class="b.color"
                    :title="`${b.label}: ${b.color === 'red' ? 'Full' : b.color === 'yellow' ? '1 left' : 'Open'}`"
                  >
                    {{ b.label }}
                  </span>
                </div>
              </div>
              <div v-if="availabilityBadges.length" class="avail-legend" aria-label="Availability legend">
                <span class="legend-item">
                  <span class="day-pill green" aria-hidden="true"> </span>
                  <span class="legend-text">2+ slots left</span>
                </span>
                <span class="legend-item">
                  <span class="day-pill yellow" aria-hidden="true"> </span>
                  <span class="legend-text">1 slot left</span>
                </span>
                <span class="legend-item">
                  <span class="day-pill red" aria-hidden="true"> </span>
                  <span class="legend-text">Full</span>
                </span>
              </div>
              <div v-if="profile?.title" class="sub">{{ profile.title }}</div>
              <div v-if="profile?.credential" class="sub">{{ profile.credential }}</div>
              <div v-if="profile?.service_focus" class="sub">{{ profile.service_focus }}</div>
              <div class="sub">Languages: {{ languagesDisplay }}</div>
              <div v-if="providerContactPhone?.display" class="sub">
                <span class="contact-label">Phone</span>
                <a v-if="providerContactPhone.telHref" class="contact-phone-link" :href="providerContactPhone.telHref">{{
                  providerContactPhone.display
                }}</a>
                <template v-else>{{ providerContactPhone.display }}</template>
              </div>
              <div v-if="acceptedInsuranceLabels.length || acceptedInsuranceItems.length" class="insurance-row">
                <div class="insurance-label">Accepted insurance</div>
                <AcceptedInsuranceBadges
                  v-if="acceptedInsuranceItems.length"
                  :items="acceptedInsuranceItems"
                  :show-label="false"
                  :show-names="true"
                />
                <div v-else class="insurance-list">
                  <span
                    v-for="name in acceptedInsuranceLabels"
                    :key="`insurance-${name}`"
                    class="insurance-pill"
                  >
                    {{ name }}
                  </span>
                </div>
              </div>
              <div v-if="normalizedSupervisors.length" class="supervisor-row">
                <div class="supervisor-label">Supervisors</div>
                <div class="supervisor-list">
                  <button
                    v-for="s in normalizedSupervisors"
                    :key="`sup-${s.id}`"
                    class="supervisor-pill"
                    type="button"
                    :title="s.is_primary ? 'Primary supervisor' : 'Supervisor'"
                    @click.stop="openSupervisorDetails(s)"
                  >
                    <div class="supervisor-avatar" aria-hidden="true">
                      <img
                        v-if="s.profile_photo_url"
                        :src="toUploadsUrl(s.profile_photo_url)"
                        alt=""
                        class="supervisor-avatar-img"
                      />
                      <span v-else class="supervisor-avatar-fallback">{{ initialsFor(s) }}</span>
                    </div>
                    <div class="supervisor-meta">
                      <div class="supervisor-name">
                        {{ s.first_name }} {{ s.last_name }}
                        <span class="supervisor-type-tag">{{ supervisorTypeLabel(s.supervisor_type) }}</span>
                        <span v-if="s.is_primary" class="primary-tag">Primary</span>
                      </div>
                      <div v-if="s.credential" class="supervisor-cred">
                        {{ s.credential }}
                      </div>
                    </div>
                  </button>
                </div>
              </div>
              <div v-if="profile?.school_info_blurb" class="blurb">
                <strong>Provider info</strong>
                <div class="blurb-text">{{ profile.school_info_blurb }}</div>
              </div>
              <div v-if="psychologyTodayHref" class="blurb pt-link">
                <a :href="psychologyTodayHref" target="_blank" rel="noopener noreferrer">Psychology Today profile</a>
              </div>
              <div class="hero-actions" data-tour="school-provider-actions">
                <button class="btn btn-secondary btn-sm" type="button" :disabled="chatWorking" @click="openChat" data-tour="school-provider-message">
                  {{ chatWorking ? 'Opening…' : 'Message provider' }}
                </button>
                <button class="btn btn-secondary btn-sm" type="button" @click="load" :disabled="loading">Refresh</button>
                <span
                  v-if="slotVerificationLabel"
                  class="status-pill"
                  :class="slotVerificationVariantClass"
                  :title="slotVerificationTooltip"
                >
                  {{ slotVerificationLabel }}
                </span>
                <button
                  v-if="canPushSlotVerify"
                  class="btn btn-secondary btn-sm"
                  type="button"
                  :disabled="pushingVerification"
                  @click="onPushSlotVerification"
                  title="Send a slot verification request to this provider"
                  data-tour="school-provider-push-verify"
                >
                  {{ pushingVerification ? 'Sending…' : (slotVerificationIsPending ? 'Re-push slot verify' : 'Push slot verify') }}
                </button>
                <button
                  v-if="canPushSlotVerify && slotVerificationIsPending"
                  class="btn btn-secondary btn-sm"
                  type="button"
                  :disabled="cancelingVerification"
                  @click="onCancelSlotVerification"
                  title="Cancel the pending slot verification request"
                >
                  {{ cancelingVerification ? 'Cancelling…' : 'Cancel verify' }}
                </button>
              </div>
            </div>
          </div>

          <div class="panel" data-tour="school-provider-daybar-panel">
            <div class="panel-title">Day</div>
            <SchoolDayBar v-model="selectedWeekday" :days="dayBarDays" />
            <div v-if="!selectedWeekday" class="muted">
              Select a day to open the soft schedule.
            </div>
          </div>

          <div
            v-if="selectedWeekday"
            class="panel"
            data-tour="school-provider-soft-schedule-panel"
          >
            <div class="panel-title">Soft schedule ({{ selectedWeekday }})</div>
            <div v-if="messagesOpen" class="muted">
              Soft schedule is collapsed while messaging is open.
            </div>
            <SoftScheduleEditor :day-only="schoolAppointmentsConnected"
              v-else
              :slots="softSlots"
              :caseload-clients="selectedDayClients"
              :client-label-mode="clientLabelMode"
              :highlight-client-id="displayHighlightClientId"
              :saving="softSaving"
              :error="softError"
              @save="saveSoftSlots"
              @move="moveSoftSlot"
            />
            <SchoolWeeklyBooking v-if="canSelfEditAvailability && !messagesOpen && !schoolAppointmentsConnected" :school-organization-id="schoolOrganizationId" :provider-user-id="providerUserId" :weekday="selectedWeekday" :revision="softSlots" />
            <SchoolBookedSessions @transition="schoolAppointmentsConnected = $event" v-if="!messagesOpen" :school-organization-id="schoolOrganizationId" :provider-user-id="providerUserId" :revision="softSlots" />
            <div v-if="skillsMeetingsLoading" class="muted" style="margin-top: 10px;">Loading skills group meetings…</div>
            <div v-else-if="skillsMeetingsError" class="muted" style="margin-top: 10px;">{{ skillsMeetingsError }}</div>
            <div v-else-if="skillsMeetings.length" class="skills-meetings">
              <div class="skills-meetings-title">Skills group meetings</div>
              <div class="skills-meetings-list">
                <div v-for="m in skillsMeetings" :key="`${m.skills_group_id}-${m.start_time}`" class="skills-meeting-row">
                  <div class="skills-meeting-time">{{ formatClock(m.start_time) }}–{{ formatClock(m.end_time) }}</div>
                  <div class="skills-meeting-name">{{ m.skills_group_name || 'Skills Group' }}</div>
                </div>
              </div>
            </div>
          </div>

          <div class="panel compact" data-tour="school-provider-caseload-summary">
            <div class="panel-title-row">
              <div class="panel-title">Slot-based caseload (summary)</div>
              <button
                v-if="canSelfEditAvailability"
                type="button"
                class="btn btn-secondary btn-sm"
                data-tour="school-provider-edit-availability"
                @click="toggleSelfEdit"
              >
                {{ selfEditOpen ? 'Close editor' : 'Edit my days / slots' }}
              </button>
            </div>
            <p v-if="canSelfEditAvailability" class="muted-small self-edit-hint">
              Slots and hours apply immediately (admins are notified). Request another school day via additional availability (approval).
            </p>
            <div v-if="selfEditOpen && canSelfEditAvailability" class="self-edit-box">
              <label class="self-edit-label">Day</label>
              <select v-model="selfEditDay" class="self-edit-input" @change="hydrateSelfEditFromDay">
                <option v-for="a in displayedCaseloadAssignments" :key="`edit-${a.day_of_week}`" :value="a.day_of_week">
                  {{ a.day_of_week }}
                </option>
              </select>
              <label class="self-edit-label">Slots total</label>
              <input v-model.number="selfEditSlots" type="number" min="0" class="self-edit-input" />
              <div class="self-edit-hours">
                <label class="self-edit-label">Hours</label>
                <input v-model="selfEditStart" type="time" class="self-edit-input" />
                <span>to</span>
                <input v-model="selfEditEnd" type="time" class="self-edit-input" />
              </div>
              <div class="self-edit-actions">
                <button type="button" class="btn btn-primary btn-sm" :disabled="selfEditSaving" @click="applySelfSlotsHours">
                  {{ selfEditSaving ? 'Saving…' : 'Apply slots / hours' }}
                </button>
                <a class="btn btn-secondary btn-sm" :href="additionalAvailabilityHref">Request another day</a>
              </div>
              <p v-if="selfEditMessage" class="muted-small">{{ selfEditMessage }}</p>
              <p v-if="selfEditError" class="error">{{ selfEditError }}</p>
            </div>
            <div class="summary-grid">
              <div
                v-for="a in displayedCaseloadAssignments"
                :key="a.day_of_week"
                class="summary-row"
                :class="{ inactive: !a.is_active }"
              >
                <div class="day-name">{{ a.day_of_week }}</div>
                <div class="badges">
                  <span class="badge badge-secondary">
                    {{ a.slots_used ?? '—' }} / {{ a.slots_total ?? '—' }} assigned
                  </span>
                  <span v-if="slotsLeftText(a)" class="badge badge-secondary">
                    {{ slotsLeftText(a) }} left
                  </span>
                  <span v-if="a.start_time || a.end_time" class="badge badge-secondary">
                    {{ formatClock(a.start_time) }} to {{ formatClock(a.end_time) }}
                  </span>
                </div>
                <div class="chips-mini">
                  <button
                    v-for="c in (a.clients || []).slice(0, 10)"
                    :key="c.id"
                    :class="[
                      'chip-mini',
                      { 'chip-mini-locked': isLockedClient(c), 'chip-mini-highlight': displayHighlightClientId === Number(c.id) }
                    ]"
                    type="button"
                    :disabled="isLockedClient(c)"
                    @click="$emit('open-client', c)"
                    :title="clientTitle(c)"
                  >
                    {{ clientShort(c) }}
                  </button>
                  <span v-if="(a.clients || []).length > 10" class="muted-small">+{{ (a.clients || []).length - 10 }}</span>
                  <span v-if="(a.clients || []).length === 0" class="muted-small">—</span>
                </div>
              </div>
              <div v-if="displayedCaseloadAssignments.length === 0" class="muted-small">
                No assigned slot days.
              </div>
            </div>
          </div>

          <div
            v-if="canViewPsychotherapyPanel"
            class="panel"
            data-tour="school-provider-clients-panel"
          >
            <div class="panel-title">Clients (psychotherapy fiscal-year totals)</div>
            <div v-if="psychotherapyLoading" class="muted">Loading psychotherapy totals…</div>
            <div v-else-if="psychotherapyError" class="muted">Psychotherapy totals unavailable.</div>
            <ClientListGrid
              v-else
              :organization-slug="String(route.params.organizationSlug || '')"
              :organization-id="Number(props.schoolOrganizationId)"
              :organization-name="schoolName"
              roster-scope="provider"
              :client-label-mode="clientLabelMode"
              :psychotherapy-totals-by-client-id="psychotherapyTotalsByClientId"
              :show-search="true"
              search-placeholder="Search clients…"
            />
          </div>
        </div>

        <div class="right">
          <div class="panel" data-tour="school-provider-messages-panel">
            <div class="panel-title messages-title">
              <span>Messages</span>
              <button
                v-if="messagesOpen"
                class="btn btn-secondary btn-sm"
                type="button"
                @click="closeMessages"
              >
                Close
              </button>
            </div>

            <div v-if="!messagesOpen" class="muted">
              Click “Message provider” to open the thread.
            </div>

            <div v-else class="messages" data-tour="school-provider-messages-thread">
              <div v-if="messagesError" class="error">{{ messagesError }}</div>
              <div v-else-if="messagesLoading" class="muted">Loading messages…</div>
              <div v-else class="message-list">
                <div v-for="m in messages" :key="m.id" class="bubble" :class="{ mine: Number(m.sender_user_id) === Number(meUserId) }">
                  <div class="bubble-meta">
                    <span class="muted-small">
                      {{ Number(m.sender_user_id) === Number(meUserId) ? 'Me' : 'Them' }}
                    </span>
                    <span class="muted-small">{{ formatTime(m.created_at) }}</span>
                  </div>
                  <div class="bubble-body">{{ m.body }}</div>
                </div>
              </div>

              <div class="composer" data-tour="school-provider-messages-composer">
                <textarea v-model="messageDraft" rows="4" style="width: 100%;" placeholder="Type a message (no PHI)…" />
                <div class="composer-actions">
                  <button class="btn btn-secondary" type="button" :disabled="sendingMessage" @click="refreshMessages">
                    Refresh
                  </button>
                  <button class="btn btn-primary" type="button" :disabled="sendingMessage || !messageDraft.trim()" @click="sendMessage">
                    {{ sendingMessage ? 'Sending…' : 'Send' }}
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>

    <div
      v-if="selectedSupervisor"
      class="supervisor-modal-overlay"
      role="dialog"
      aria-modal="true"
      aria-label="Supervisor details"
      @click.self="closeSupervisorDetails"
    >
      <div class="supervisor-modal-card">
        <div class="supervisor-modal-header">
          <strong>Supervisor details</strong>
          <button class="btn btn-secondary btn-sm" type="button" @click="closeSupervisorDetails">Close</button>
        </div>
        <div class="supervisor-modal-body">
          <div class="supervisor-modal-top">
            <div class="supervisor-avatar supervisor-avatar-lg" aria-hidden="true">
              <img
                v-if="selectedSupervisor.profile_photo_url"
                :src="toUploadsUrl(selectedSupervisor.profile_photo_url)"
                alt=""
                class="supervisor-avatar-img"
              />
              <span v-else class="supervisor-avatar-fallback">{{ initialsFor(selectedSupervisor) }}</span>
            </div>
            <div class="supervisor-modal-meta">
              <div class="supervisor-modal-name">
                {{ selectedSupervisor.first_name }} {{ selectedSupervisor.last_name }}
                <span v-if="selectedSupervisor.is_primary" class="primary-tag">Primary</span>
              </div>
              <div v-if="selectedSupervisor.credential" class="supervisor-modal-line">
                {{ selectedSupervisor.credential }}
              </div>
              <div v-if="selectedSupervisor.email" class="supervisor-modal-line">
                <a :href="`mailto:${selectedSupervisor.email}`">{{ selectedSupervisor.email }}</a>
              </div>
            </div>
          </div>
          <div class="supervisor-modal-note">
            Supervises {{ providerDisplayName }} for this organization.
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup>
import { computed, onMounted, ref, watch, nextTick } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import api from '../../../services/api';
import SchoolDayBar from './SchoolDayBar.vue';
import SoftScheduleEditor from './SoftScheduleEditor.vue';
import SchoolWeeklyBooking from './SchoolWeeklyBooking.vue';
import SchoolBookedSessions from './SchoolBookedSessions.vue';
import ClientListGrid from '../ClientListGrid.vue';
import { useAuthStore } from '../../../store/auth';
import { toUploadsUrl } from '../../../utils/uploadsUrl';
import AcceptedInsuranceBadges from '../../admin/AcceptedInsuranceBadges.vue';
import { supervisorTypeLabel } from '../../../constants/supervisorTypes.js';
import { formatPhoneForDisplay } from '../../../utils/phoneDisplay.js';
import { psychologyTodayHref as toPsychologyTodayHref } from '../../../utils/psychologyTodayUrl.js';
import { isSchoolScheduleClientLocked } from '../../../utils/schoolStaffRoiLabels.js';
import {
  useSlotVerification,
  canPushSlotVerification,
  statusPillText,
  statusPillVariant
} from '../../../composables/useSlotVerification';

const props = defineProps({
  schoolOrganizationId: { type: Number, required: true },
  providerUserId: { type: Number, required: true },
  /** Display name for the school/program (shown in client list). */
  schoolName: { type: String, default: '' },
  /** Hogwarts public demo: back stays on /school-onboarding/demo instead of /:slug/dashboard */
  publicDemoMode: { type: Boolean, default: false }
});
const schoolAppointmentsConnected = ref(false);
watch(()=>[props.schoolOrganizationId,props.providerUserId],()=>{schoolAppointmentsConnected.value=false;});

defineEmits(['open-client']);

const authStore = useAuthStore();
const route = useRoute();
const router = useRouter();
const meUserId = computed(() => authStore.user?.id || null);
const roleNorm = computed(() => String(authStore.user?.role || '').toLowerCase());
const isSelfProfile = computed(() => Number(props.providerUserId || 0) === Number(meUserId.value || 0));
const canSelfEditAvailability = computed(() => {
  if (!isSelfProfile.value || props.publicDemoMode) return false;
  return ['provider', 'provider_plus', 'intern', 'intern_plus', 'clinical_practice_assistant'].includes(roleNorm.value);
});
const additionalAvailabilityHref = computed(() => {
  const slug = String(route.params.organizationSlug || '').trim();
  return slug ? `/${slug}/dashboard?sp=additional-availability` : '#';
});

const selfEditOpen = ref(false);
const selfEditSaving = ref(false);
const selfEditDay = ref('');
const selfEditSlots = ref(0);
const selfEditStart = ref('');
const selfEditEnd = ref('');
const selfEditMessage = ref('');
const selfEditError = ref('');
const selfEditBaseline = ref({ slots: 0, start: '', end: '' });

function hydrateSelfEditFromDay() {
  const day = String(selfEditDay.value || '');
  const a = (displayedCaseloadAssignments.value || []).find((x) => String(x.day_of_week) === day);
  selfEditSlots.value = Number(a?.slots_total || 0);
  selfEditStart.value = String(a?.start_time || '').slice(0, 5);
  selfEditEnd.value = String(a?.end_time || '').slice(0, 5);
  selfEditBaseline.value = {
    slots: Number(a?.slots_total || 0),
    start: String(a?.start_time || '').slice(0, 5),
    end: String(a?.end_time || '').slice(0, 5)
  };
  selfEditMessage.value = '';
  selfEditError.value = '';
}

function toggleSelfEdit() {
  selfEditOpen.value = !selfEditOpen.value;
  if (selfEditOpen.value) {
    const first = displayedCaseloadAssignments.value?.[0];
    selfEditDay.value = String(first?.day_of_week || selectedWeekday.value || '');
    hydrateSelfEditFromDay();
  }
}

async function applySelfSlotsHours() {
  if (!canSelfEditAvailability.value || !props.schoolOrganizationId) return;
  const day = String(selfEditDay.value || '').trim();
  if (!day) return;
  selfEditSaving.value = true;
  selfEditError.value = '';
  selfEditMessage.value = '';
  try {
    await api.post(`/school-portal/${props.schoolOrganizationId}/provider-availability/apply`, {
      dayOfWeek: day,
      slotsTotal: Number(selfEditSlots.value || 0),
      fromSlotsTotal: Number(selfEditBaseline.value.slots || 0),
      fromStartTime: selfEditBaseline.value.start,
      fromEndTime: selfEditBaseline.value.end,
      startTime: String(selfEditStart.value || '').slice(0, 5),
      endTime: String(selfEditEnd.value || '').slice(0, 5)
    });
    selfEditMessage.value = 'Saved. Admins were notified to acknowledge.';
    selfEditBaseline.value = {
      slots: Number(selfEditSlots.value || 0),
      start: String(selfEditStart.value || '').slice(0, 5),
      end: String(selfEditEnd.value || '').slice(0, 5)
    };
    await load();
  } catch (e) {
    selfEditError.value = e?.response?.data?.error?.message || e?.message || 'Could not save availability.';
  } finally {
    selfEditSaving.value = false;
  }
}

const canViewPsychotherapyPanel = computed(() => (
  roleNorm.value === 'provider' ||
  roleNorm.value === 'admin' ||
  roleNorm.value === 'staff' ||
  roleNorm.value === 'super_admin' ||
  roleNorm.value === 'clinical_practice_assistant' ||
  roleNorm.value === 'provider_plus'
));

const profilePhotoUrl = computed(() => toUploadsUrl(profile.value?.profile_photo_url || null));

const backToProviders = () => {
  if (props.publicDemoMode) {
    const q = { ...(route.query || {}) };
    delete q.provider;
    delete q.providerId;
    delete q.provider_user_id;
    delete q.chat;
    if (!q.sp) q.sp = 'providers';
    router.push({ path: route.path, query: q }).catch(() => {});
    return;
  }
  const slug = String(route.params.organizationSlug || '').trim();
  if (!slug) {
    router.back();
    return;
  }
  router.push({ path: `/${slug}/dashboard`, query: { sp: 'providers' } });
};

const profile = ref(null);
const caseload = ref(null);
const loading = ref(false);
const error = ref('');

const psychotherapyTotalsByClientId = ref(null);
const psychotherapyLoading = ref(false);
const psychotherapyError = ref('');
const psychotherapyFiscalYearStart = ref('');

const selectedWeekday = ref(null);

const softSlots = ref([]);
const softLoading = ref(false);
const softSaving = ref(false);
const softError = ref('');
const skillsMeetings = ref([]);
const skillsMeetingsLoading = ref(false);
const skillsMeetingsError = ref('');

const chatWorking = ref(false);
const chatError = ref('');
const chatThreadId = ref(null);

const messagesOpen = ref(false);
const messagesLoading = ref(false);
const messagesError = ref('');
const messages = ref([]);
const messageDraft = ref('');
const sendingMessage = ref(false);
const selectedSupervisor = ref(null);

const clientLabelMode = ref('codes'); // shared portal setting
const toggleClientLabelMode = () => {
  const next = clientLabelMode.value === 'codes' ? 'initials' : 'codes';
  clientLabelMode.value = next;
  try {
    window.localStorage.setItem('schoolPortalClientLabelMode', next);
  } catch {
    // ignore
  }
};
const clientShort = (c) => {
  const mode = String(clientLabelMode.value || 'codes');
  const src = mode === 'initials' ? (c?.initials || c?.identifier_code) : (c?.identifier_code || c?.initials);
  let raw = String(src || '').replace(/\s+/g, '');
  if (mode !== 'initials') raw = raw.toUpperCase();
  if (isLockedClient(c)) {
    if (raw) {
      if (raw.length >= 6) return `${raw.slice(0, 3)}${raw.slice(-3)}`;
      return raw;
    }
    return String(c?.school_portal_locked_label || 'NO ROI').trim() || 'NO ROI';
  }
  if (!raw) return '—';
  if (raw.length >= 6) return `${raw.slice(0, 3)}${raw.slice(-3)}`;
  return raw;
};

const isLockedClient = (c) => isSchoolScheduleClientLocked(c);

const clientTitle = (c) => {
  if (isLockedClient(c)) {
    const state = String(c?.school_staff_effective_access_state || '').toLowerCase();
    if (state === 'expired') {
      return 'ROI EXPIRED: Release of information is expired. Client label is visible for schedule context only.';
    }
    return 'ROI LOCKED: ROI is missing, pending, or requires packet update/approval. Client label is visible for schedule context only.';
  }
  const mode = String(clientLabelMode.value || 'codes');
  if (mode === 'codes' && c?.initials) return `Initials: ${c.initials}`;
  return 'Open client';
};

const weekdayList = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'];
const dayBarDays = ref(weekdayList.map((d) => ({ weekday: d, has_providers: false })));
const hasAssignedSlots = (assignment) => {
  if (!assignment?.is_active) return false;
  const total = Number(assignment?.slots_total ?? 0);
  const used = Number(assignment?.slots_used ?? 0);
  return (Number.isFinite(total) && total > 0) || (Number.isFinite(used) && used > 0);
};
const displayedCaseloadAssignments = computed(() => {
  const list = Array.isArray(caseload.value?.assignments) ? caseload.value.assignments : [];
  const byDay = new Map(list.map((a) => [String(a?.day_of_week || ''), a]));
  return weekdayList
    .map((day) => byDay.get(day))
    .filter((a) => a && hasAssignedSlots(a));
});
const recomputeDayBar = () => {
  const availabilityStatusFor = (a) => {
    const total = Number(a?.slots_total ?? 0);
    const used = Number(a?.slots_used ?? 0);
    const totalOk = Number.isFinite(total) && total > 0;
    const usedOk = Number.isFinite(used) && used >= 0;
    const available = totalOk && usedOk ? (total - used) : null;
    if (available === null) return 'green'; // best-effort default for active days
    if (available <= 0) return 'red';
    if (available === 1) return 'yellow';
    return 'green';
  };

  dayBarDays.value = displayedCaseloadAssignments.value.map((a) => {
    const d = String(a?.day_of_week || '');
    return {
      weekday: d,
      has_providers: true,
      availability_status: availabilityStatusFor(a)
    };
  });
  if (!dayBarDays.value.some((d) => d.weekday === selectedWeekday.value)) {
    selectedWeekday.value = null;
  }
};

const providerContactPhone = computed(() => {
  const p = profile.value || {};
  if (String(p.tenant_contact_phone || '').trim()) {
    return formatPhoneForDisplay(p.tenant_contact_phone, p.tenant_contact_phone_extension);
  }
  const phone = p.work_phone || p.phone_number || '';
  const ext = p.work_phone_extension || '';
  if (!String(phone || '').trim()) return null;
  return formatPhoneForDisplay(phone, ext);
});

const routeHighlightClientId = computed(() => {
  const raw = route.query?.highlightClient ?? route.query?.highlight_client ?? '';
  const n = Number.parseInt(String(raw || ''), 10);
  return Number.isFinite(n) && n > 0 ? n : null;
});

const routeFocusWeekday = computed(() => {
  const d = String(route.query?.weekday || route.query?.week || '').trim();
  const allowed = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'];
  return allowed.includes(d) ? d : null;
});

/** Keeps outline visible after we strip navigation query params (soft slots load async). */
const profileHighlightClientId = ref(null);
let profileHighlightClearTimer = null;
const displayHighlightClientId = computed(() => profileHighlightClientId.value ?? routeHighlightClientId.value);

const languagesDisplay = computed(() => {
  const raw = String(profile.value?.languages_spoken || '').trim();
  return raw || 'English';
});

const availabilityBadges = computed(() => {
  const list = Array.isArray(caseload.value?.assignments) ? caseload.value.assignments : [];
  const short = (d) => {
    const s = String(d || '');
    return s === 'Thursday' ? 'Thu' : s.slice(0, 3);
  };
  const out = [];
  for (const a of list) {
    if (!a?.is_active) continue;
    const total = Number(a?.slots_total ?? 0);
    const used = Number(a?.slots_used ?? 0);
    const totalOk = Number.isFinite(total) && total > 0;
    const usedOk = Number.isFinite(used) && used >= 0;
    const available = totalOk && usedOk ? (total - used) : null;
    let color = 'green';
    if (available !== null) {
      if (available <= 0) color = 'red';
      else if (available === 1) color = 'yellow';
      else color = 'green';
    }
    out.push({ key: String(a.day_of_week), label: short(a.day_of_week), color });
  }
  return out;
});

const slotsLeftText = (a) => {
  const total = Number(a?.slots_total);
  const used = Number(a?.slots_used);
  if (Number.isFinite(total) && total >= 0 && Number.isFinite(used) && used >= 0) {
    return String(Math.max(0, total - used));
  }
  const avail = Number(a?.slots_available);
  if (Number.isFinite(avail) && avail >= 0) return String(avail);
  return '';
};

const selectedDayClients = ref([]);
const recomputeSelectedDayClients = () => {
  const day = String(selectedWeekday.value || '');
  const a = displayedCaseloadAssignments.value.find((x) => String(x.day_of_week) === day) || null;
  selectedDayClients.value = Array.isArray(a?.clients) ? a.clients : [];
};

const initialsFor = (p) => {
  const f = String(p?.first_name || '').trim();
  const l = String(p?.last_name || '').trim();
  const a = f ? f[0] : '';
  const b = l ? l[0] : '';
  return `${a}${b}`.toUpperCase() || 'P';
};

const normalizedSupervisors = computed(() => {
  const list = Array.isArray(profile.value?.supervisors) ? profile.value.supervisors : [];
  if (list.length) return list;
  const one = profile.value?.supervisor;
  if (one?.id) return [{ ...one, is_primary: true }];
  return [];
});

const providerDisplayName = computed(() => {
  const first = String(profile.value?.first_name || '').trim();
  const last = String(profile.value?.last_name || '').trim();
  const full = `${first} ${last}`.trim();
  return full || 'this provider';
});

const psychologyTodayHref = computed(() => toPsychologyTodayHref(profile.value?.psychology_today_url));

const openSupervisorDetails = (supervisor) => {
  selectedSupervisor.value = supervisor || null;
};

const closeSupervisorDetails = () => {
  selectedSupervisor.value = null;
};

const acceptedInsuranceLabels = computed(() => {
  const items = Array.isArray(profile.value?.insurances_accepted) ? profile.value.insurances_accepted : [];
  return items
    .map((x) => String(x?.label || x?.insurance_key || '').trim())
    .filter(Boolean);
});

const acceptedInsuranceItems = computed(() => {
  const items = Array.isArray(profile.value?.insurances_accepted) ? profile.value.insurances_accepted : [];
  return items
    .map((x) => ({
      insurance_definition_id: x.insurance_key,
      name: x.name || x.label,
      label: x.label || x.name,
      logo_path: x.logo_path || null,
      logo_url: x.logo_url || null,
      effective_date: x.effective_date || null,
      source: x.source || 'self',
      inherited_from_name: x.inherited_from_name || null
    }))
    .filter((x) => x.name || x.label);
});

const computeFiscalYearStartYmd = (d) => {
  const dt = d instanceof Date ? d : new Date(d);
  if (Number.isNaN(dt.getTime())) return '';
  const y = dt.getFullYear();
  const m = dt.getMonth() + 1;
  const startYear = m >= 8 ? y : (y - 1);
  return `${startYear}-08-01`;
};

const loadPsychotherapyCompliance = async () => {
  if (!canViewPsychotherapyPanel.value) {
    psychotherapyError.value = '';
    psychotherapyTotalsByClientId.value = null;
    return;
  }
  try {
    psychotherapyLoading.value = true;
    psychotherapyError.value = '';
    psychotherapyTotalsByClientId.value = null;
    if (!psychotherapyFiscalYearStart.value) {
      psychotherapyFiscalYearStart.value = computeFiscalYearStartYmd(new Date());
    }
    const aff = await api.get(`/school-portal/${props.schoolOrganizationId}/affiliation`);
    const agencyId = aff.data?.active_agency_id ? Number(aff.data.active_agency_id) : null;
    if (!agencyId) return;
    const r = await api.get('/billing-reports/session-totals', {
      params: {
        agencyId,
        fiscalYearStart: psychotherapyFiscalYearStart.value,
        providerUserId: Number(props.providerUserId)
      }
    });
    psychotherapyTotalsByClientId.value = r.data?.byClientId || {};
  } catch (e) {
    // Non-blocking: if the agency context isn't available or access is denied, don't break the profile.
    psychotherapyError.value = e?.response?.data?.error?.message || '';
    psychotherapyTotalsByClientId.value = null;
  } finally {
    psychotherapyLoading.value = false;
  }
};

const load = async () => {
  try {
    loading.value = true;
    error.value = '';

    const [p, c] = await Promise.all([
      api.get(`/school-portal/${props.schoolOrganizationId}/providers/${props.providerUserId}/profile`),
      api.get(`/school-portal/${props.schoolOrganizationId}/providers/${props.providerUserId}/caseload-slots`)
    ]);
    profile.value = p.data || null;
    caseload.value = c.data || null;
    recomputeDayBar();
    recomputeSelectedDayClients();
    await loadPsychotherapyCompliance();
  } catch (e) {
    error.value = e.response?.data?.error?.message || 'Failed to load provider profile';
  } finally {
    loading.value = false;
  }
};

const fetchSoftSlots = async () => {
  if (!selectedWeekday.value) return;
  try {
    softLoading.value = true;
    softError.value = '';
    const r = await api.get(
      `/school-portal/${props.schoolOrganizationId}/days/${encodeURIComponent(String(selectedWeekday.value))}/providers/${props.providerUserId}/soft-slots`
    );
    softSlots.value = Array.isArray(r.data?.slots) ? r.data.slots : [];
  } catch (e) {
    softError.value = e.response?.data?.error?.message || 'Failed to load soft schedule';
    softSlots.value = [];
  } finally {
    softLoading.value = false;
  }
};

const saveSoftSlots = async (slots) => {
  if (!selectedWeekday.value) return;
  try {
    softSaving.value = true;
    softError.value = '';
    await api.put(
      `/school-portal/${props.schoolOrganizationId}/days/${encodeURIComponent(String(selectedWeekday.value))}/providers/${props.providerUserId}/soft-slots`,
      { slots }
    );
    await fetchSoftSlots();
  } catch (e) {
    softError.value = e.response?.data?.error?.message || 'Failed to save soft schedule';
  } finally {
    softSaving.value = false;
  }
};

const moveSoftSlot = async ({ slotId, direction }) => {
  if (!selectedWeekday.value || !slotId) return;
  try {
    softSaving.value = true;
    softError.value = '';
    await api.post(
      `/school-portal/${props.schoolOrganizationId}/days/${encodeURIComponent(String(selectedWeekday.value))}/providers/${props.providerUserId}/soft-slots/${slotId}/move`,
      { direction }
    );
    await fetchSoftSlots();
  } catch (e) {
    softError.value = e.response?.data?.error?.message || 'Failed to move slot';
  } finally {
    softSaving.value = false;
  }
};

const formatClock = (t) => {
  const raw = String(t || '').slice(0, 5);
  if (!raw) return '—';
  const [hh, mm] = raw.split(':').map((x) => parseInt(x, 10));
  if (!Number.isFinite(hh) || !Number.isFinite(mm)) return raw;
  const suffix = hh >= 12 ? 'PM' : 'AM';
  const h12 = hh % 12 === 0 ? 12 : hh % 12;
  return `${h12}:${String(mm).padStart(2, '0')} ${suffix}`;
};

const fetchSkillsMeetings = async () => {
  if (!selectedWeekday.value) {
    skillsMeetings.value = [];
    return;
  }
  try {
    skillsMeetingsLoading.value = true;
    skillsMeetingsError.value = '';
    const r = await api.get(`/school-portal/${props.schoolOrganizationId}/skills-group-meetings`, {
      params: { providerUserId: props.providerUserId, weekday: selectedWeekday.value }
    });
    skillsMeetings.value = Array.isArray(r.data) ? r.data : [];
  } catch (e) {
    skillsMeetingsError.value = e.response?.data?.error?.message || 'Failed to load skills group meetings';
    skillsMeetings.value = [];
  } finally {
    skillsMeetingsLoading.value = false;
  }
};

const formatTime = (d) => {
  try {
    return new Date(d).toLocaleString();
  } catch {
    return '';
  }
};

const refreshMessages = async () => {
  if (!chatThreadId.value) return;
  try {
    messagesLoading.value = true;
    messagesError.value = '';
    const r = await api.get(`/chat/threads/${chatThreadId.value}/messages`, { params: { limit: 120 } });
    messages.value = Array.isArray(r.data) ? r.data : [];
  } catch (e) {
    messagesError.value = e.response?.data?.error?.message || 'Failed to load messages';
    messages.value = [];
  } finally {
    messagesLoading.value = false;
  }
};

const closeMessages = () => {
  messagesOpen.value = false;
  messageDraft.value = '';
};

const openChat = async () => {
  try {
    chatWorking.value = true;
    chatError.value = '';
    // Resolve active agency for this school/program org (used for chat threading + notifications).
    const aff = await api.get(`/school-portal/${props.schoolOrganizationId}/affiliation`);
    const agencyId = aff.data?.active_agency_id ? Number(aff.data.active_agency_id) : null;
    if (!agencyId) {
      chatError.value = 'No active agency affiliation found for this organization.';
      return;
    }
    const r = await api.post('/chat/threads/direct', {
      agencyId,
      organizationId: Number(props.schoolOrganizationId),
      otherUserId: Number(props.providerUserId)
    });
    chatThreadId.value = r.data?.threadId || null;
    if (!chatThreadId.value) {
      chatError.value = 'Unable to open chat thread.';
      return;
    }
    messagesOpen.value = true;
    messageDraft.value = '';
    await refreshMessages();
  } catch (e) {
    chatError.value = e.response?.data?.error?.message || e.message || 'Failed to open chat';
  } finally {
    chatWorking.value = false;
  }
};

const sendMessage = async () => {
  if (!chatThreadId.value) return;
  const body = String(messageDraft.value || '').trim();
  if (!body) return;
  try {
    sendingMessage.value = true;
    messagesError.value = '';
    await api.post(`/chat/threads/${chatThreadId.value}/messages`, { body });
    messageDraft.value = '';
    await refreshMessages();
  } catch (e) {
    messagesError.value = e.response?.data?.error?.message || e.message || 'Failed to send message';
  } finally {
    sendingMessage.value = false;
  }
};

onMounted(load);
watch(() => [props.schoolOrganizationId, props.providerUserId], load);

const schoolOrgIdRef = computed(() => props.schoolOrganizationId);
const slotVerification = useSlotVerification(schoolOrgIdRef);
const canPushSlotVerify = computed(() => canPushSlotVerification(roleNorm.value));
const slotVerificationRequest = computed(() => slotVerification.requestForProvider(props.providerUserId));
const slotVerificationLabel = computed(() => statusPillText(slotVerificationRequest.value));
const slotVerificationVariantClass = computed(() => {
  const v = statusPillVariant(slotVerificationRequest.value);
  return v ? `status-${v}` : '';
});
const slotVerificationIsPending = computed(() => (
  String(slotVerificationRequest.value?.status || '').toUpperCase() === 'PENDING'
));
const slotVerificationTooltip = computed(() => {
  const r = slotVerificationRequest.value;
  if (!r) return '';
  const status = String(r.status || '').toUpperCase();
  const when = r.created_at ? new Date(r.created_at).toLocaleString() : '';
  if (status === 'PENDING') return `Verification pending since ${when}`;
  if (status === 'CONFIRMED') return `Provider confirmed slots${r.responded_at ? ` at ${new Date(r.responded_at).toLocaleString()}` : ''}`;
  if (status === 'CHANGES_REQUESTED') return `Provider requested slot changes${r.responded_at ? ` at ${new Date(r.responded_at).toLocaleString()}` : ''}`;
  if (status === 'CANCELLED') return `Cancelled${r.cancelled_at ? ` at ${new Date(r.cancelled_at).toLocaleString()}` : ''}`;
  return '';
});

const pushingVerification = ref(false);
const cancelingVerification = ref(false);

const onPushSlotVerification = async () => {
  const id = Number(props.providerUserId || 0);
  if (!id) return;
  if (slotVerificationIsPending.value) {
    const ok = window.confirm('There is already a pending verification for this provider. Push another reminder?');
    if (!ok) return;
  }
  const note = window.prompt('Optional message to include with this verification request (visible to the provider). Leave blank to send default.', '');
  if (note === null) return;
  pushingVerification.value = true;
  try {
    await slotVerification.pushVerification(id, { message: String(note || '').trim() });
  } catch (e) {
    window.alert(e?.response?.data?.error?.message || 'Failed to push slot verification.');
  } finally {
    pushingVerification.value = false;
  }
};

const onCancelSlotVerification = async () => {
  const r = slotVerificationRequest.value;
  if (!r?.id) return;
  const ok = window.confirm('Cancel this pending slot verification request?');
  if (!ok) return;
  cancelingVerification.value = true;
  try {
    await slotVerification.cancelRequest(r.id);
  } catch (e) {
    window.alert(e?.response?.data?.error?.message || 'Failed to cancel slot verification.');
  } finally {
    cancelingVerification.value = false;
  }
};

onMounted(() => {
  if (canPushSlotVerify.value && props.schoolOrganizationId) {
    slotVerification.fetchOrgRequests();
  }
});
watch(
  () => [props.schoolOrganizationId, canPushSlotVerify.value],
  () => {
    if (canPushSlotVerify.value && props.schoolOrganizationId) {
      slotVerification.fetchOrgRequests({ force: true });
    }
  }
);

onMounted(() => {
  try {
    const saved = window.localStorage.getItem('schoolPortalClientLabelMode');
    if (saved === 'codes' || saved === 'initials') clientLabelMode.value = saved;
  } catch {
    // ignore
  }
});


watch(selectedWeekday, async () => {
  recomputeSelectedDayClients();
  await fetchSoftSlots();
  await fetchSkillsMeetings();
});

// If routed from the Providers directory "Message" button, auto-open chat.
watch(
  () => [String(route.query?.chat || ''), profile.value?.provider_user_id],
  async ([chat, pid]) => {
    if (chat !== '1') return;
    if (!pid) return;
    if (messagesOpen.value) return;
    await openChat();
  },
  { immediate: true }
);

watch(
  () => [caseload.value, routeHighlightClientId.value],
  async ([cl, cid]) => {
    if (!cid || !cl) return;
    profileHighlightClientId.value = cid;
    if (profileHighlightClearTimer) clearTimeout(profileHighlightClearTimer);
    profileHighlightClearTimer = setTimeout(() => {
      profileHighlightClientId.value = null;
      profileHighlightClearTimer = null;
    }, 14000);

    const fixed = routeFocusWeekday.value;
    if (fixed) {
      selectedWeekday.value = fixed;
    } else {
      const list = Array.isArray(cl.assignments) ? cl.assignments : [];
      let found = null;
      for (const a of list) {
        const clients = Array.isArray(a?.clients) ? a.clients : [];
        if (clients.some((c) => Number(c?.id) === cid)) {
          found = String(a.day_of_week || '') || null;
          break;
        }
      }
      if (found) selectedWeekday.value = found;
    }
    await nextTick();
    try {
      const q = { ...route.query };
      let changed = false;
      if ('highlightClient' in q) {
        delete q.highlightClient;
        changed = true;
      }
      if ('highlight_client' in q) {
        delete q.highlight_client;
        changed = true;
      }
      if ('weekday' in q) {
        delete q.weekday;
        changed = true;
      }
      if ('week' in q) {
        delete q.week;
        changed = true;
      }
      if (changed) await router.replace({ path: route.path, query: q });
    } catch {
      // ignore
    }
  },
  { flush: 'post' }
);
</script>

<style scoped>
.provider-school-profile {
  display: grid;
  gap: 12px;
}
.header {
  display: flex;
  gap: 10px;
  align-items: center;
}
.spacer { flex: 1; }
.loading, .error { padding: 10px 0; }
.error { color: #c33; }

.grid {
  display: grid;
  grid-template-columns: 1.45fr 0.95fr;
  gap: 12px;
  align-items: start;
}
.left, .right { display: grid; gap: 12px; }
.profile-hero {
  display: flex;
  gap: 14px;
  align-items: flex-start;
  border: 1px solid var(--border);
  border-radius: 14px;
  background: white;
  padding: 16px;
}
.avatar-lg {
  width: 280px;
  height: 280px;
  border-radius: 44px;
  border: 1px solid var(--border);
  background: var(--bg);
  display: grid;
  place-items: center;
  overflow: hidden;
  font-weight: 900;
  flex: 0 0 auto;
  font-size: 56px;
}
.avatar-img { width: 100%; height: 100%; object-fit: cover; display: block; }
.name-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}
.name {
  font-weight: 900;
  color: var(--text-primary);
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.leave-badge {
  flex-shrink: 0;
  padding: 4px 10px;
  border-radius: 8px;
  font-size: 12px;
  font-weight: 700;
  background: rgba(245, 158, 11, 0.2);
  color: var(--warning, #b45309);
  border: 1px solid rgba(245, 158, 11, 0.4);
}
.avail-badges {
  display: inline-flex;
  gap: 6px;
  flex-wrap: wrap;
  justify-content: flex-end;
  flex: 0 0 auto;
}
.avail-legend {
  display: flex;
  gap: 12px;
  align-items: center;
  flex-wrap: wrap;
  margin-top: 6px;
  color: var(--text-secondary);
  font-size: 12px;
  font-weight: 800;
}
.legend-item {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}
.legend-text { line-height: 1; }
.avail-legend .day-pill {
  width: 14px;
  height: 14px;
  padding: 0;
  border-radius: 999px;
}
.supervisor-row {
  margin-top: 10px;
  display: grid;
  gap: 6px;
}
.insurance-row {
  margin-top: 10px;
  display: grid;
  gap: 6px;
}
.insurance-label {
  font-size: 12px;
  font-weight: 800;
  color: var(--text-secondary);
}
.insurance-list {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}
.insurance-pill {
  display: inline-flex;
  align-items: center;
  border: 1px solid var(--border);
  background: var(--bg);
  border-radius: 999px;
  padding: 6px 10px;
  font-size: 12px;
  font-weight: 800;
  color: var(--text-primary);
}
.supervisor-list {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}
.supervisor-label {
  font-size: 12px;
  font-weight: 800;
  color: var(--text-secondary);
}
.supervisor-pill {
  display: inline-flex;
  align-items: center;
  gap: 10px;
  border: 1px solid var(--border);
  background: var(--bg);
  border-radius: 999px;
  padding: 6px 10px;
  width: fit-content;
  max-width: 100%;
}
.supervisor-pill:hover {
  border-color: rgba(79, 70, 229, 0.38);
  box-shadow: 0 0 0 3px rgba(79, 70, 229, 0.10);
}
.supervisor-pill[type="button"] {
  cursor: pointer;
  text-align: left;
}
.supervisor-avatar {
  width: 26px;
  height: 26px;
  border-radius: 999px;
  border: 1px solid var(--border);
  background: white;
  overflow: hidden;
  display: grid;
  place-items: center;
  flex: 0 0 auto;
}
.supervisor-avatar-img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
}
.supervisor-avatar-fallback {
  font-size: 11px;
  font-weight: 900;
  color: var(--text-secondary);
}
.supervisor-avatar-lg {
  width: 56px;
  height: 56px;
}
.supervisor-meta {
  min-width: 0;
}
.supervisor-name {
  font-size: 13px;
  font-weight: 900;
  color: var(--text-primary);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.primary-tag {
  margin-left: 8px;
  font-size: 11px;
  font-weight: 900;
  color: #065f46;
  background: rgba(16, 185, 129, 0.12);
  border: 1px solid rgba(16, 185, 129, 0.28);
  padding: 2px 8px;
  border-radius: 999px;
}
.supervisor-type-tag {
  margin-left: 8px;
  font-size: 11px;
  font-weight: 700;
  color: #374151;
  background: rgba(107, 114, 128, 0.12);
  border: 1px solid rgba(107, 114, 128, 0.25);
  padding: 2px 8px;
  border-radius: 999px;
}
.supervisor-cred {
  font-size: 12px;
  color: var(--text-secondary);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.supervisor-modal-overlay {
  position: fixed;
  inset: 0;
  background: rgba(15, 23, 42, 0.45);
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 12px;
  z-index: 1600;
}
.supervisor-modal-card {
  width: min(460px, 96vw);
  background: white;
  border: 1px solid var(--border);
  border-radius: 14px;
  box-shadow: var(--shadow);
  overflow: hidden;
}
.supervisor-modal-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 12px 14px;
  border-bottom: 1px solid var(--border);
}
.supervisor-modal-body {
  padding: 14px;
  display: grid;
  gap: 10px;
}
.supervisor-modal-top {
  display: flex;
  align-items: center;
  gap: 12px;
}
.supervisor-modal-meta {
  min-width: 0;
}
.supervisor-modal-name {
  font-size: 16px;
  font-weight: 900;
  color: var(--text-primary);
}
.supervisor-modal-line {
  margin-top: 2px;
  color: var(--text-secondary);
  font-size: 13px;
}
.supervisor-modal-line a {
  color: inherit;
  text-decoration: underline;
}
.supervisor-modal-note {
  font-size: 12px;
  color: var(--text-secondary);
}
.day-pill {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  padding: 4px 8px;
  border-radius: 999px;
  font-size: 11px;
  font-weight: 900;
  border: 1px solid var(--border);
  background: var(--bg);
  color: var(--text-primary);
}
.day-pill.green {
  border-color: rgba(16, 185, 129, 0.55);
  background: rgba(16, 185, 129, 0.08);
}
.day-pill.yellow {
  border-color: rgba(245, 158, 11, 0.65);
  background: rgba(245, 158, 11, 0.10);
}
.day-pill.red {
  border-color: rgba(239, 68, 68, 0.65);
  background: rgba(239, 68, 68, 0.10);
}
.sub { color: var(--text-secondary); margin-top: 2px; }
.contact-label {
  display: inline-block;
  margin-right: 6px;
  font-size: 0.68rem;
  font-weight: 800;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: var(--text-secondary, #64748b);
  opacity: 0.9;
}
 .hero-actions { display: flex; gap: 10px; margin-top: 10px; flex-wrap: wrap; align-items: center; }
.status-pill {
  display: inline-flex;
  align-items: center;
  padding: 4px 10px;
  border-radius: 999px;
  font-size: 12px;
  font-weight: 900;
  border: 1px solid var(--border);
  background: var(--bg);
  color: var(--text-primary);
  white-space: nowrap;
}
.status-pill.status-warning {
  border-color: rgba(245, 158, 11, 0.65);
  background: rgba(245, 158, 11, 0.10);
  color: #92400e;
}
.status-pill.status-success {
  border-color: rgba(16, 185, 129, 0.55);
  background: rgba(16, 185, 129, 0.10);
  color: #065f46;
}
.status-pill.status-muted {
  color: var(--text-secondary);
}
.blurb {
  margin-top: 10px;
  border: 1px solid var(--border);
  border-radius: 12px;
  background: var(--bg);
  padding: 10px;
}
.blurb-text {
  margin-top: 6px;
  color: var(--text-secondary);
  white-space: pre-wrap;
  max-height: 220px;
  overflow: auto;
}
.pt-link {
  margin-top: 8px;
}
.pt-link a {
  font-weight: 700;
  color: var(--primary, #B80016);
}
label {
  display: block;
  font-size: 12px;
  font-weight: 800;
  color: var(--text-secondary);
}
.input {
  width: 100%;
  margin-top: 6px;
  padding: 10px 12px;
  border: 1px solid var(--border);
  border-radius: 10px;
  background: var(--bg);
}

.panel {
  border: 1px solid var(--border);
  border-radius: 14px;
  background: white;
  padding: 14px;
}
.panel.compact { padding: 12px; }
.panel-title {
  font-weight: 900;
  color: var(--text-primary);
  margin-bottom: 10px;
}
.panel-title-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  margin-bottom: 6px;
}
.panel-title-row .panel-title { margin-bottom: 0; }
.self-edit-hint { margin: 0 0 10px; }
.self-edit-box {
  display: grid;
  gap: 8px;
  margin-bottom: 12px;
  padding: 10px 12px;
  border: 1px solid var(--border);
  border-radius: 10px;
  background: #f8fafc;
}
.self-edit-label {
  font-size: 11px;
  font-weight: 800;
  text-transform: uppercase;
  letter-spacing: 0.04em;
  color: var(--text-secondary);
}
.self-edit-input {
  width: 100%;
  border: 1px solid #cbd5e1;
  border-radius: 8px;
  padding: 6px 8px;
  font: inherit;
}
.self-edit-hours {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}
.self-edit-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  align-items: center;
}
.skills-meetings {
  margin-top: 10px;
  border-top: 1px dashed var(--border);
  padding-top: 10px;
}
.skills-meetings-title {
  font-weight: 800;
  font-size: 13px;
  color: var(--text-secondary);
  margin-bottom: 6px;
}
.skills-meetings-list {
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.skills-meeting-row {
  display: flex;
  align-items: center;
  gap: 10px;
  border: 1px solid var(--border);
  border-radius: 10px;
  padding: 6px 8px;
  background: var(--bg);
  font-size: 13px;
}
.skills-meeting-time {
  font-weight: 700;
  min-width: 110px;
}
.messages-title {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 10px;
}
.messages {
  display: grid;
  gap: 10px;
}
.message-list {
  max-height: 56vh;
  overflow: auto;
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding-right: 4px;
}
.bubble {
  border: 1px solid var(--border);
  border-radius: 12px;
  padding: 10px 12px;
  background: var(--bg);
}
.bubble.mine {
  margin-left: auto;
  background: #ecfdf5;
  border-color: #a7f3d0;
}
.bubble-meta {
  display: flex;
  justify-content: space-between;
  gap: 10px;
  margin-bottom: 6px;
}
.bubble-body {
  white-space: pre-wrap;
}
.composer-actions {
  display: flex;
  justify-content: flex-end;
  gap: 10px;
  margin-top: 10px;
}
.summary-grid { display: grid; gap: 8px; }
.summary-row {
  border: 1px solid var(--border);
  border-radius: 12px;
  background: var(--bg);
  padding: 10px;
  display: grid;
  gap: 8px;
}
.summary-row.inactive { opacity: 0.7; }
.day-name { font-weight: 900; }
.badges { display: flex; gap: 8px; flex-wrap: wrap; }
.chips-mini { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }
.chip-mini {
  border: 1px solid var(--border);
  background: white;
  border-radius: 999px;
  padding: 6px 8px;
  font-weight: 900;
  letter-spacing: 0.05em;
  font-size: 11px;
}
.chip-mini-locked {
  background: #f3f4f6;
  color: #6b7280;
  border-color: #d1d5db;
}
.chip-mini-locked:disabled {
  cursor: default;
}
.chip-mini-highlight {
  outline: 2px solid rgba(79, 70, 229, 0.85);
  outline-offset: 1px;
}
.contact-phone-link {
  color: inherit;
  text-decoration: underline;
  text-underline-offset: 2px;
}
.dot {
  display: inline-block;
  width: 7px;
  height: 7px;
  border-radius: 999px;
  background: var(--danger, #d92d20);
  margin-left: 8px;
  vertical-align: middle;
}
.muted { color: var(--text-secondary); font-size: 13px; }
.muted-small { color: var(--text-secondary); font-size: 12px; }

@media (max-width: 1100px) {
  .grid { grid-template-columns: 1fr; }
  .avatar-lg {
    width: 200px;
    height: 200px;
    border-radius: 34px;
    font-size: 40px;
  }
}
</style>

