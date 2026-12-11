<template>
  <section class="staff-history" aria-label="Staff meeting history">
    <form class="employee-search" @submit.prevent="findEmployees">
      <label>Find an employee
        <input v-model.trim="employeeSearch" type="search" placeholder="Employee name" />
      </label>
      <button type="submit" class="btn btn-secondary" :disabled="employeeLoading">Find employees</button>
    </form>
    <p v-if="employeeError" role="alert" class="error">{{ employeeError }}</p>
    <div v-else-if="employeeResults" class="employee-results">
      <p v-if="!employeeResults.length" class="muted">No matching employees in this organization.</p>
      <button v-for="person in employeeResults" :key="person.id" type="button" class="btn btn-secondary btn-sm"
        :aria-pressed="employeeId === person.id" @click="selectEmployee(person)">
        {{ person.name }}{{ person.inactive ? ' (inactive)' : '' }}
      </button>
    </div>

    <form class="history-filters" @submit.prevent="load">
      <label>Search meetings
        <input v-model.trim="search" type="search" placeholder="Meeting, host, scheduler, or location" />
      </label>
      <label>Meeting type
        <select v-model="category">
          <option value="">All types</option>
          <option v-for="(label, key) in meetingHistoryCategories" :key="key" :value="key">{{ label }}</option>
        </select>
      </label>
      <label>From <input v-model="from" type="date" /></label>
      <label>Through <input v-model="to" type="date" :min="from || undefined" /></label>
      <button type="submit" class="btn btn-primary" :disabled="loading">Search meetings</button>
    </form>

    <div class="history-heading">
      <h2>{{ employee ? `Meetings for ${employee.name}` : 'All organization meetings' }}</h2>
      <button v-if="employeeId" type="button" class="btn btn-secondary btn-sm" @click="selectEmployee(null)">Show all employees</button>
      <p v-if="!loading && !error" class="muted">{{ total }} {{ total === 1 ? 'meeting' : 'meetings' }}</p>
    </div>
    <p v-if="error" role="alert" class="error">{{ error }}</p>
    <p v-if="loading" role="status" class="muted">Loading meetings…</p>
    <p v-else-if="!error && !rows.length" class="muted">No meetings match these filters.</p>

    <article v-for="row in rows" :key="meetingKey(row)" class="meeting">
      <button type="button" class="meeting-heading" :aria-expanded="opened === meetingKey(row)" @click="toggleMeeting(row)">
        <span>
          <strong>{{ row.title }}</strong>
          <span>{{ meetingHistoryCategories[row.category] || humanize(row.category) }} · {{ statusLabel(row) }}</span>
        </span>
        <span>
          <span>{{ dateLabel(row.startAt, row.timeZone) }} – {{ dateLabel(row.endAt, row.timeZone) }}</span>
          <span>{{ row.inPerson ? row.location || 'In person · location unrecorded' : 'Virtual or location unrecorded' }}</span>
        </span>
        <span>{{ row.hostName ? `Led by ${row.hostName}` : 'Host unrecorded' }}</span>
      </button>
      <div v-if="opened === meetingKey(row)" class="meeting-detail">
        <p v-if="detailLoading" role="status" class="muted">Loading attendance and compensation…</p>
        <p v-else-if="detailError" role="alert" class="error">{{ detailError }}</p>
        <template v-else-if="detail">
          <p v-if="detail.meeting.scheduledBy">Scheduled by {{ detail.meeting.scheduledBy }}</p>
          <p v-if="detail.meeting.completedAt">Finalized {{ dateLabel(detail.meeting.completedAt, detail.meeting.timeZone) }}</p>
          <h3>Participants and recorded compensation</h3>
          <p v-if="detail.reviewUnavailable" role="alert">The compensation preview could not be verified. Payroll should review the attendance and claim records.</p>
          <p v-if="!detail.participants.length" class="muted">No participants recorded.</p>
          <div v-else class="participant-table">
            <table>
              <thead><tr><th scope="col">Person</th><th scope="col">Role</th><th scope="col">Attendance</th><th scope="col">Payroll claims</th></tr></thead>
              <tbody>
                <tr v-for="(person, index) in detail.participants" :key="person.userId ?? `guest-${index}`"
                  :class="{ 'selected-employee': employeeId && Number(person.userId) === Number(employeeId) }">
                  <th scope="row">{{ person.name || 'Unnamed participant' }}</th>
                  <td>{{ person.role }}</td>
                  <td>{{ attendanceLabel(person) }}</td>
                  <td>
                    <ul v-if="person.claims.length">
                      <li v-for="claim in person.claims" :key="claim.id">
                        Claim #{{ claim.id }} · {{ humanize(claim.status) }}
                        <template v-if="claim.minutes != null"> · {{ claim.minutes }} min</template>
                        <template v-if="detail.canSeeAmount && claim.appliedAmount != null"> · {{ formatAmount(claim.appliedAmount) }} applied</template>
                      </li>
                    </ul>
                    <span v-else>No linked claim</span>
                    <div v-if="detail.canSeeAmount && person.compensationReview" class="compensation-review">
                      <p>{{ person.compensationReview.action }}</p>
                      <p>{{ person.compensationReview.minutes }} min · {{ person.compensationReview.attendanceSource }} · {{ person.compensationReview.serviceCode }}</p>
                      <p>{{ person.compensationReview.classification }} · {{ person.compensationReview.classificationSource }}
                        <template v-if="person.compensationReview.effectiveOn"> effective {{ person.compensationReview.effectiveOn }}</template></p>
                      <p v-if="person.compensationReview.hourlyRate">{{ person.compensationReview.rateSource }} · {{ formatAmount(person.compensationReview.hourlyRate) }} per hour</p>
                      <p v-if="person.compensationReview.candidateClaimIds?.length">Compare claims {{ person.compensationReview.candidateClaimIds.join(', ') }}</p>
                    </div>
                    <small v-if="person.coverage">{{ humanize(person.coverage) }}</small>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </template>
      </div>
    </article>
    <button v-if="hasMore" type="button" class="btn btn-secondary" :disabled="loading" @click="loadMore">Load more meetings</button>
  </section>
</template>

<script setup>
import { ref, watch } from 'vue';
import api from '../../services/api';
import { meetingHistoryCategories } from '../../utils/meetingHistoryCategories.js';
import { parseScheduleUtcInstant } from '../../utils/scheduleEventInstants.js';

const props = defineProps({ agencyId: { type: Number, required: true } });
const base = '/team-meetings/staff-history';
const employeeSearch = ref('');
const employeeResults = ref(null);
const employeeError = ref('');
const employeeLoading = ref(false);
const employeeId = ref(null);
const employee = ref(null);
const category = ref('');
const search = ref('');
const from = ref('');
const to = ref('');
const rows = ref([]);
const total = ref(0);
const hasMore = ref(false);
const loading = ref(false);
const error = ref('');
const opened = ref('');
const detail = ref(null);
const detailError = ref('');
const detailLoading = ref(false);
let employeeRequest = 0;
let historyRequest = 0;
let detailRequest = 0;
let appliedFilters = {};

const meetingKey = row => `${row.type}:${row.id}`;
const humanize = value => String(value || 'Unrecorded').toLowerCase().replaceAll('_', ' ').replace(/^./, letter => letter.toUpperCase());
const errorMessage = (e, fallback) => e?.response?.data?.error?.message || fallback;
const formatAmount = value => Number(value).toLocaleString(undefined, { style: 'currency', currency: 'USD' });

function dateLabel(value, timeZone) {
  const date = parseScheduleUtcInstant(value);
  if (!date) return 'Unrecorded';
  const options = { dateStyle: 'medium', timeStyle: 'short' };
  try {
    return date.toLocaleString(undefined, { ...options, timeZone: timeZone || undefined });
  } catch {
    return date.toLocaleString(undefined, options);
  }
}

function statusLabel(row) {
  return ['cancelled', 'canceled'].includes(String(row.status).toLowerCase()) ? 'Canceled'
    : row.completedAt ? 'Completed' : humanize(row.status);
}

function attendanceLabel(person) {
  if (person.attendanceMinutes != null) return `${person.attendanceMinutes} min recorded`;
  if (person.attended) return 'Presence recorded';
  return person.invited ? 'Invited · attendance unrecorded' : 'Unrecorded';
}

async function findEmployees() {
  const request = ++employeeRequest;
  employeeLoading.value = true;
  employeeResults.value = null;
  employeeError.value = '';
  try {
    const { data } = await api.get(`${base}/employees`, {
      params: { agencyId: props.agencyId, search: employeeSearch.value }, skipGlobalLoading: true
    });
    if (request === employeeRequest) employeeResults.value = data.employees;
  } catch (e) {
    if (request === employeeRequest) employeeError.value = errorMessage(e, 'Could not find employees. Try again.');
  } finally {
    if (request === employeeRequest) employeeLoading.value = false;
  }
}

function selectEmployee(person) {
  employeeId.value = person?.id ?? null;
  employee.value = person;
  return load();
}

function load() {
  appliedFilters = { agencyId: props.agencyId, employeeId: employeeId.value, category: category.value,
    search: search.value, from: from.value, to: to.value };
  ++detailRequest;
  opened.value = '';
  detail.value = null;
  rows.value = [];
  total.value = 0;
  hasMore.value = false;
  return fetchPage(0);
}

function loadMore() {
  return fetchPage(rows.value.length);
}

async function fetchPage(offset) {
  const request = ++historyRequest;
  loading.value = true;
  error.value = '';
  try {
    const { data } = await api.get(base, {
      params: { ...appliedFilters, offset }, skipGlobalLoading: true
    });
    if (request !== historyRequest) return;
    employee.value = data.employee;
    rows.value = offset ? [...rows.value, ...data.meetings] : data.meetings;
    total.value = data.total;
    hasMore.value = data.hasMore;
  } catch (e) {
    if (request === historyRequest) error.value = errorMessage(e, 'Could not load staff meetings. Try again.');
  } finally {
    if (request === historyRequest) loading.value = false;
  }
}

async function toggleMeeting(row) {
  const request = ++detailRequest;
  const key = meetingKey(row);
  const closing = opened.value === key;
  opened.value = closing ? '' : key;
  detail.value = null;
  detailError.value = '';
  detailLoading.value = !closing;
  if (closing) return;
  try {
    const { data } = await api.get(`${base}/${row.type}/${row.id}`, {
      params: { agencyId: props.agencyId }, skipGlobalLoading: true
    });
    if (request === detailRequest) detail.value = data;
  } catch (e) {
    if (request === detailRequest) detailError.value = errorMessage(e, 'Could not load the meeting record. Try again.');
  } finally {
    if (request === detailRequest) detailLoading.value = false;
  }
}

watch(() => props.agencyId, () => {
  ++employeeRequest;
  employeeSearch.value = '';
  employeeResults.value = null;
  employeeError.value = '';
  employeeLoading.value = false;
  void selectEmployee(null);
}, { immediate: true });
</script>

<style scoped>
.staff-history { display: grid; gap: 16px; }
.history-filters,.employee-search,.employee-results,.history-heading { display: flex; flex-wrap: wrap; align-items: flex-end; gap: 12px; }
.history-heading { align-items: center; }
.history-heading h2,.history-heading p { margin: 0; }
label { display: grid; gap: 6px; font-weight: 600; }
input,select { min-height: 40px; padding: 7px 9px; color: inherit; background: var(--bg-primary,#fff); border: 1px solid var(--border-light,#ccd6df); border-radius: 8px; }
.meeting { border: 1px solid var(--border-light,#dce5e9); border-radius: 12px; background: var(--bg-primary,#fff); }
.meeting-heading { width: 100%; display: grid; grid-template-columns: 1.1fr 1.2fr .7fr; gap: 12px; padding: 16px; text-align: left; background: transparent; color: inherit; border: 0; border-radius: inherit; cursor: pointer; }
.meeting-heading > span { display: grid; gap: 5px; align-content: start; overflow-wrap: anywhere; }
.meeting-heading span span,.meeting-detail small { color: var(--text-secondary,#536676); }
.meeting-detail { padding: 16px; border-top: 1px solid var(--border-light,#dce5e9); }
.participant-table { overflow-x: auto; }
table { width: 100%; border-collapse: collapse; }
th,td { padding: 10px; text-align: left; border-bottom: 1px solid var(--border-light,#dce5e9); }
td ul { margin: 0; padding-left: 17px; }
small { display: block; margin-top: 4px; }
.selected-employee { background: var(--bg-alt,#eff6fa); }
@media (max-width: 650px) { .meeting-heading { grid-template-columns: 1fr; } }
</style>
