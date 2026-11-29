<template>
  <section class="session-snapshot" aria-label="Weekly session and documentation snapshot">
    <header class="snapshot-header">
      <div class="snapshot-heading">
        <span class="snapshot-mark"><ChartNoAxesColumnIncreasing :size="22" aria-hidden="true" /></span>
        <div>
          <h2>Weekly session &amp; documentation snapshot</h2>
          <p>Your activity in this company</p>
        </div>
      </div>
      <div class="snapshot-controls">
        <label class="snapshot-range">
          <CalendarDays :size="17" aria-hidden="true" />
          <select v-model.number="weeksAgo" aria-label="Snapshot week">
            <option v-for="option in weeks" :key="option" :value="option">{{ weekLabel(option) }}</option>
          </select>
        </label>
        <button type="button" class="snapshot-refresh" aria-label="Refresh session snapshot" :disabled="loading" @click="load">
          <RefreshCw :size="17" aria-hidden="true" />
        </button>
      </div>
    </header>

    <slot name="navigation" />
    <p v-if="loading" class="snapshot-message" role="status">Loading your session snapshot…</p>
    <p v-else-if="error" class="snapshot-message snapshot-error" role="alert">
      Your session snapshot could not load. Use Refresh to try again.
    </p>

    <div v-if="snapshot" class="snapshot-content" :aria-busy="loading">
      <details v-for="group in groups" :key="group.title" :open="group.expanded">
        <summary>
          <component :is="group.icon" :size="19" aria-hidden="true" />
          <h3>{{ group.title }}</h3>
          <span v-if="group.summary" class="snapshot-summary" :class="{ 'is-alert': group.alert }">{{ group.summary }}</span>
          <ChevronDown class="snapshot-chevron" :size="18" aria-hidden="true" />
        </summary>
        <div class="snapshot-details">
          <dl>
            <div v-for="metric in group.metrics" :key="metric.label" class="snapshot-metric" :class="{ 'is-alert': metric.alert }">
              <dt>{{ metric.label }}</dt>
              <dd>{{ metric.value }}</dd>
              <dd v-if="metric.caption" class="snapshot-caption">{{ metric.caption }}</dd>
            </div>
          </dl>
          <p v-if="group.description" class="snapshot-description">{{ group.description }}</p>
        </div>
      </details>
    </div>
  </section>
</template>

<script setup>
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import { Armchair, CalendarDays, ChartNoAxesColumnIncreasing, ChevronDown, FileText, Layers, RefreshCw, UsersRound } from '@lucide/vue';
import api from '../../services/api';

const props = defineProps({
  agencyId: { type: [Number, String], required: true },
  timeZone: { type: String, default: '' },
  showDocumentation: { type: Boolean, default: true },
  compact: Boolean,
  request: { type: Function, default: null }
});
const weeks = Array.from({ length: 13 }, (_, index) => index);
const weeksAgo = ref(0);
const snapshot = ref(null);
const loading = ref(false);
const error = ref(false);
let requestId = 0;
const date = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
const formatDate = value => date.format(new Date(`${value}T12:00:00Z`));
const formatRange = (start, end) => `${formatDate(start)} – ${formatDate(end)}`;
const count = value => value == null ? 'Unavailable' : value.toLocaleString('en-US');
const percentage = value => value == null ? 'No data' : `${value}%`;
const comparison = (percent, prior) => percent == null ? `${prior} prior week` : `${percent > 0 ? '+' : ''}${percent}% vs. prior week (${prior})`;
function formatMinutes(minutes) {
  if (minutes == null) return 'No signed notes';
  const hours = Math.floor(minutes / 60);
  return hours ? `${hours}h ${minutes % 60}m` : `${minutes}m`;
}

function weekLabel(option) {
  const label = option === 0 ? 'This week' : option === 1 ? 'Last week' : `${option} weeks ago`;
  if (option !== weeksAgo.value || !snapshot.value) return label;
  return `${label} · ${formatRange(snapshot.value.weekStart, snapshot.value.weekEnd)}`;
}

async function load() {
  const id = ++requestId;
  snapshot.value = null;
  error.value = false;
  if (!Number(props.agencyId)) {
    loading.value = false;
    return;
  }
  loading.value = true;
  try {
    const params = { agencyId: props.agencyId, weeksAgo: weeksAgo.value, timeZone: props.timeZone || undefined };
    const data = props.request ? await props.request(params) : (await api.get('/dashboard/my-session-snapshot', {
      params, skipGlobalLoading: true, skipAuthRedirect: true
    })).data;
    if (id !== requestId) return;
    if (!data?.weekly) throw new Error('Session snapshot unavailable');
    snapshot.value = data;
  } catch {
    if (id === requestId) error.value = true;
  } finally {
    if (id === requestId) loading.value = false;
  }
}

watch([() => props.agencyId, () => props.timeZone, weeksAgo], load, { immediate: true });
onBeforeUnmount(() => { requestId++; });

const groups = computed(() => {
  if (!snapshot.value) return [];
  const { weekly: w, comparison: c, termination, utilization, reportingHours, timeZone } = snapshot.value;
  const documentation = {
    title: 'Documentation efficiency', icon: FileText,
    summary: `${formatMinutes(w.averageSigningMinutes)} average · ${percentage(w.within24Rate)} signed within ${reportingHours}h`,
    metrics: [
      { label: 'Average to provider signature', value: formatMinutes(w.averageSigningMinutes), caption: 'From the scheduled end of the visit' },
      { label: 'Signed within 24 hours', value: percentage(w.within24Rate), caption: `${w.signedWithin24Hours} of ${w.signed} signed notes` },
      { label: 'Awaiting provider signature', value: count(w.awaitingSignature), caption: `${w.overdue} past 24 hours`, alert: w.overdue > 0 }
    ]
  };
  return [
    {
      title: 'Sessions', icon: CalendarDays, expanded: !props.compact,
      summary: comparison(c.completedChange, c.priorCompleted),
      metrics: [
        { label: 'Scheduled', value: count(w.scheduled), caption: 'Includes booked visits that were later canceled' },
        { label: '12-week average scheduled', value: count(c.averageScheduled), caption: `${c.averageCompleted} completed per week on average` },
        { label: 'Completed', value: `${w.completed} of ${w.scheduled}`, caption: `${percentage(w.completionRate)} completion rate` }
      ],
      description: `Weeks are Monday through Sunday in ${timeZone}.`
    },
    {
      title: 'Attendance & cancellations', icon: UsersRound, expanded: !props.compact,
      summary: `${w.canceled} canceled · ${w.noShows} no-shows`,
      metrics: [
        { label: 'Cancellations', value: `${w.canceled} of ${w.scheduled}`, caption: `${percentage(w.cancellationRate)} of bookings` },
        { label: 'Provider cancellations', value: count(w.providerCanceled) },
        { label: 'Client or guardian cancellations', value: count(w.clientCanceled) },
        { label: 'No-shows', value: count(w.noShows), caption: w.otherCanceled ? `${w.otherCanceled} other or unattributed cancellations` : '' }
      ]
    },
    {
      title: 'Office visit confirmation', icon: Armchair,
      summary: `${w.officeUnconfirmed} of ${w.officeEligible} unconfirmed`,
      metrics: [
        { label: 'Office visits without confirmation', value: `${w.officeUnconfirmed} of ${w.officeEligible}`, caption: percentage(w.officeUnconfirmedRate) },
        { label: 'Compared with previous week', value: comparison(c.officeUnconfirmedChange, c.priorOfficeUnconfirmed) }
      ],
      description: 'Based on confirmation recorded for office visits that were not canceled.'
    },
    ...(props.showDocumentation ? [documentation] : []),
    {
      title: 'Workflow insights', icon: Layers,
      summary: `${percentage(w.keptRate)} kept${props.showDocumentation ? ` · ${w.overdue} notes past 24h` : ''}`,
      metrics: [
        { label: 'Kept-session rate', value: percentage(w.keptRate), caption: 'Completed visits out of completed, canceled and no-show visits' },
        { label: 'Visit setting', value: `${w.office} office · ${w.telehealth} telehealth`, caption: w.scheduled
            ? `${Math.round(100 * w.office / w.scheduled)}% office · ${Math.round(100 * w.telehealth / w.scheduled)}% telehealth · ${w.otherSettings} other or unspecified`
            : 'No booked visits' },
        { label: 'Past visits awaiting an outcome', value: count(w.waitingAttendance) }
      ]
    },
    {
      title: 'Caseload & terminations', icon: ChartNoAxesColumnIncreasing,
      summary: utilization.overThreshold == null ? 'Visit totals unavailable' : `${utilization.overThreshold} over ${utilization.threshold} visits`,
      alert: utilization.overThreshold > 0,
      metrics: [
        { label: `Clients over ${utilization.threshold} visits`, value: count(utilization.overThreshold), alert: utilization.overThreshold > 0,
          caption: `${utilization.clients} assigned clients · ${formatRange(utilization.start, utilization.end)}` },
        { label: `Clients at ${utilization.threshold} visits`, value: count(utilization.atThreshold), caption: `Counts through ${formatDate(utilization.today)}` },
        { label: 'Average visits before termination', value: termination.averageSessions == null ? 'No recorded terminations' : count(termination.averageSessions),
          caption: `${termination.clients} terminations attributed to you · ${formatRange(termination.start, termination.end)}` }
      ],
      description: 'Caseload visit totals use the company’s clinical session history. The termination average uses your completed appointments through each termination date.'
    }
  ];
});
</script>

<style scoped>
.session-snapshot { container-type: inline-size; background: var(--bg-card, #fff); color: var(--text-primary, #102943); border: 1px solid var(--border, #d7e3ed); border-radius: 12px; padding: 16px; margin-block: 14px; min-width: 0; }
.snapshot-header, .snapshot-heading, .snapshot-controls { display: flex; align-items: center; gap: 10px; }
.snapshot-header { flex-wrap: wrap; justify-content: space-between; margin-bottom: 12px; }
.snapshot-mark { display: grid; place-items: center; width: 39px; height: 39px; flex: none; background: #eaf3fb; color: #1b5d96; border-radius: 7px; }
.snapshot-heading h2 { font-size: clamp(1rem, 2.4cqi, 1.32rem); color: inherit; margin: 0; line-height: 1.25; }
.snapshot-heading p { color: var(--text-secondary, #496279); margin: 2px 0 0; font-size: .85rem; }
.snapshot-range, .snapshot-refresh { display: flex; align-items: center; gap: 7px; min-height: 36px; padding-inline: 9px; border: 1px solid var(--border, #ccdce8); border-radius: 6px; background: var(--bg-card, #fff); color: inherit; }
.snapshot-controls { min-width: 0; }
.snapshot-range { min-width: 0; }
.snapshot-range svg, .snapshot-refresh { flex: none; }
.snapshot-range select { min-width: 0; max-width: 100%; border: 0; padding: 4px 0; background: transparent; color: inherit; font: inherit; font-size: .8rem; }
.snapshot-refresh { cursor: pointer; }
.snapshot-refresh:disabled { cursor: wait; opacity: .55; }
.snapshot-content { display: grid; gap: 7px; }
.snapshot-content details { min-width: 0; border: 1px solid var(--border, #d8e5ef); border-radius: 7px; }
.snapshot-content summary { display: grid; grid-template-columns: auto minmax(0, 1fr) auto auto; align-items: center; gap: 9px; list-style: none; background: #edf4fa; color: #163b5b; border-radius: 6px; padding: 9px 11px; cursor: pointer; }
.snapshot-content summary::-webkit-details-marker { display: none; }
.snapshot-content summary:focus-visible { outline: 2px solid #1b5d96; outline-offset: 1px; }
.snapshot-content h3 { font-size: .95rem; line-height: 1.2; color: inherit; margin: 0; }
.snapshot-summary { font-size: .8rem; font-weight: 600; }
.snapshot-chevron { grid-column: 4; }
.snapshot-content details[open] .snapshot-chevron { transform: rotate(180deg); }
.snapshot-details { padding: 8px; }
.snapshot-details dl { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 166px), 1fr)); gap: 8px; margin: 0; }
.snapshot-metric { border: 1px solid var(--border, #e0e9f0); border-radius: 6px; min-width: 0; padding: 8px 10px; }
.snapshot-metric dt { font-size: .8rem; color: var(--text-secondary, #495e72); }
.snapshot-metric dd { margin: 2px 0 0; font-size: 1.18rem; line-height: 1.2; font-weight: 700; }
.snapshot-metric dd.snapshot-caption, .snapshot-description, .snapshot-message { color: var(--text-secondary, #495e72); font-size: .76rem; font-weight: 400; line-height: 1.4; }
.snapshot-description { margin: 6px 2px 0; }
.snapshot-message { margin: 5px 0 1px; }
.snapshot-error, .snapshot-summary.is-alert { color: #a42420; }
.snapshot-metric.is-alert { border-color: #e0a49f; background: #fff5f3; color: #8e2420; }
.snapshot-metric.is-alert dt, .snapshot-metric.is-alert .snapshot-caption { color: #743730; }
@container (max-width: 550px) {
  .snapshot-content summary { grid-template-columns: auto minmax(0, 1fr) auto; column-gap: 7px; row-gap: 3px; }
  .snapshot-chevron { grid-column: 3; grid-row: 1; }
  .snapshot-summary { grid-column: 2 / 4; }
  .snapshot-content h3 { font-size: .88rem; }
}
</style>
