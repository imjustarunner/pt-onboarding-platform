<template>
  <section class="session-snapshot" aria-label="Weekly session and documentation snapshot">
    <header class="snapshot-header">
      <div class="snapshot-heading">
        <img class="snapshot-mark" :src="snapshotMark" alt="" width="40" height="40" />
        <div>
          <h2>Weekly session &amp; documentation snapshot</h2>
          <p>{{ snapshotBrand }} · Your activity</p>
        </div>
      </div>
      <button type="button" class="snapshot-toggle" :aria-expanded="!collapsed" :aria-controls="detailsId" @click="toggleCollapsed">
        <ChevronDown :size="16" aria-hidden="true" :class="{ 'point-up': !collapsed }" />
        {{ collapsed ? 'Expand' : 'Collapse' }}
      </button>
      <div class="snapshot-controls">
        <label v-if="agencies.length > 1" class="snapshot-range">
          <Building2 :size="16" aria-hidden="true" />
          <select v-model.number="selectedAgencyId" aria-label="Snapshot agency">
            <option value="">All agencies</option>
            <option v-for="agency in agencies" :key="agency.id" :value="agency.id">{{ agency.name }}</option>
          </select>
        </label>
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

    <nav v-if="links.length" class="snapshot-links" aria-label="My Dashboard shortcuts">
      <component v-for="{ key, label, icon, image, target } in links" :key="key"
        :is="typeof target === 'function' ? 'button' : target.to ? 'RouterLink' : 'a'"
        v-bind="typeof target === 'function' ? { type: 'button', onClick: target } : target">
        <img v-if="image" :src="image" alt="" width="18" height="18" />
        <component :is="icon" v-else :size="18" aria-hidden="true" />
        {{ label }}
      </component>
    </nav>
    <p v-if="loading" class="snapshot-message" role="status">Loading your session snapshot…</p>
    <p v-else-if="error" class="snapshot-message snapshot-error" role="alert">
      Your session snapshot could not load. Use Refresh to try again.
    </p>

    <div v-if="snapshot && collapsed" class="snapshot-tile-grid">
      <button v-for="group in groups" :key="group.title" type="button" class="snapshot-tile" :class="{ 'is-alert': group.alert }"
        :aria-label="`Expand ${group.title}: ${group.headline} · ${group.detail}`" @click="expandGroup(group.title)">
        <span><component :is="group.icon" :size="16" aria-hidden="true" />{{ group.title }}</span>
        <strong>{{ group.headline }}</strong>
        <small>{{ group.detail }}</small>
      </button>
    </div>
    <div v-show="!collapsed" :id="detailsId" ref="panel" class="snapshot-content" :aria-busy="loading">
      <details v-for="group in groups" :key="group.title" :data-group="group.title" :open="group.expanded">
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
import { computed, nextTick, onBeforeUnmount, ref, useId, watch } from 'vue';
import { Armchair, BriefcaseBusiness, Building2, CalendarDays, ChartNoAxesColumnIncreasing, ChevronDown, FileText, Layers, RefreshCw, UsersRound } from '@lucide/vue';
import api from '../../services/api';
import { nluOrganization } from '../../utils/nluSessionJoin';
import { nluCompactMark } from '../../utils/tenantBrandAssets';
import { AURICWELL_MARK_URL } from '../../constants/auricwellBrand';
import { CONVERSA_ICON_URL } from '../../constants/conversa';

const shortcutItems = [
  { key: 'schedule', label: 'Schedule', icon: CalendarDays },
  { key: 'conversa', label: 'Conversa', image: CONVERSA_ICON_URL },
  { key: 'work', label: 'Note Workspace', icon: BriefcaseBusiness },
  { key: 'tasks', label: 'Outlign', image: '/assets/outlign/icon.svg' }
];

const props = defineProps({
  agencyId: { type: [Number, String], required: true },
  timeZone: { type: String, default: '' },
  showDocumentation: { type: Boolean, default: true },
  learning: Boolean,
  compact: Boolean,
  collapsed: Boolean,
  shortcuts: { type: Object, default: () => ({}) },
  request: { type: Function, default: null }
});
const emit = defineEmits(['update:collapsed']);
const detailsId = useId();
const panel = ref(null);
const agencies = ref([]);
const selectedAgencyId = ref('');
const snapshotAgency = computed(()=>agencies.value.find(a=>Number(a.id)===Number(selectedAgencyId.value||props.agencyId)));
const snapshotBrand = computed(()=>props.learning ? (snapshotAgency.value?.name || (nluOrganization(Number(props.agencyId)) ? 'Next Level Up' : 'Learning')) : 'AuricWell');
const snapshotMark = computed(()=>props.learning ? (nluCompactMark(snapshotAgency.value?.slug,snapshotAgency.value?.name) || snapshotAgency.value?.logo_url || (nluOrganization(Number(selectedAgencyId.value||props.agencyId), snapshotAgency.value?.slug) ? '/assets/branding/NextLevelUpLteal.png' : '/assets/outlign/icon.svg')) : AURICWELL_MARK_URL);
const links = computed(() => shortcutItems.filter(item => props.shortcuts[item.key])
  .map(item => ({ ...item, target: props.shortcuts[item.key] })));

function toggleCollapsed() {
  emit('update:collapsed', !props.collapsed);
}

async function expandGroup(title) {
  emit('update:collapsed', false);
  await nextTick();
  const group = [...(panel.value?.querySelectorAll('details') || [])].find(item => item.dataset.group === title);
  if (!group) return;
  group.open = true;
  group.querySelector('summary')?.focus();
}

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
    const params = { snapshotAgencyId: selectedAgencyId.value || undefined, weeksAgo: weeksAgo.value, timeZone: props.timeZone || undefined };
    const data = props.request ? await props.request(params) : (await api.get('/dashboard/my-session-snapshot', {
      params, headers: { 'X-Agency-Id': String(props.agencyId) }, skipGlobalLoading: true, skipAuthRedirect: true
    })).data;
    if (id !== requestId) return;
    if (!data?.weekly) throw new Error('Session snapshot unavailable');
    agencies.value = data.agencies || [];
    snapshot.value = data;
  } catch {
    if (id === requestId) error.value = true;
  } finally {
    if (id === requestId) loading.value = false;
  }
}

watch(() => props.agencyId, () => {
  agencies.value = [];
  selectedAgencyId.value = '';
});
watch([() => props.agencyId, () => props.timeZone, weeksAgo, selectedAgencyId], load, { immediate: true });
onBeforeUnmount(() => { requestId++; });

const groups = computed(() => {
  if (!snapshot.value) return [];
  const { weekly: w, comparison: c, termination, utilization, reportingHours, timeZone } = snapshot.value;
  const documentation = {
    title: 'Documentation efficiency', icon: FileText,
    headline: formatMinutes(w.averageSigningMinutes), detail: w.within24Rate == null ? 'Signing turnaround' : `${w.within24Rate}% signed within 24 hours`,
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
      headline: `${w.completed} / ${w.scheduled}`, detail: 'Completed / scheduled',
      summary: comparison(c.completedChange, c.priorCompleted),
      metrics: [
        { label: 'Scheduled', value: count(w.scheduled), caption: 'Includes booked visits that were later canceled' },
        { label: '12-week average scheduled', value: count(c.averageScheduled), caption: `${c.averageCompleted} completed per week on average` },
        { label: 'Completed', value: `${w.completed} of ${w.scheduled}`, caption: `${percentage(w.completionRate)} completion rate` }
      ],
      description: `Weeks are Monday through Sunday in ${timeZone}.`
    },
    {
      title: 'Attendance & cancellations', icon: UsersRound,
      headline: `${w.canceled} canceled`, detail: `${w.noShows} no-shows`,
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
      headline: `${w.officeUnconfirmed} / ${w.officeEligible}`, detail: 'Office visits unconfirmed',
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
      headline: w.keptRate == null ? 'No outcomes' : `${w.keptRate}% kept`,
      detail: props.showDocumentation ? `${w.overdue} notes past 24h` : `${w.waitingAttendance} visits awaiting outcome`,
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
      headline: count(utilization.overThreshold), detail: `Clients over ${utilization.threshold} visits`,
      summary: utilization.overThreshold == null ? 'Visit totals unavailable' : `${utilization.overThreshold} over ${utilization.threshold} visits`,
      alert: utilization.overThreshold > 0,
      metrics: [
        { label: `Clients over ${utilization.threshold} visits`, value: count(utilization.overThreshold), alert: utilization.overThreshold > 0,
          caption: `${utilization.clients} assigned clients · ${formatRange(utilization.start, utilization.end)}` },
        { label: `Clients at ${utilization.threshold} visits`, value: count(utilization.atThreshold), caption: `Counts through ${formatDate(utilization.today)}` },
        { label: 'Average visits before termination', value: termination.averageSessions == null ? 'No recorded terminations' : count(termination.averageSessions),
          caption: `${termination.clients} terminations attributed to you · ${formatRange(termination.start, termination.end)}` }
      ],
      description: 'Caseload visit totals use each agency’s clinical session history. The termination average uses your completed appointments through each termination date.'
    }
  ];
});
</script>

<style scoped>
.session-snapshot {
  container-type: inline-size;
  --snapshot-ink: #112b49;
  --snapshot-muted: #47607a;
  --snapshot-line: #d4e1ee;
  --snapshot-tint: #edf4fb;
  background: #fff;
  color: var(--snapshot-ink);
  border: 1px solid var(--snapshot-line);
  border-top: 3px solid #d8a534;
  border-radius: 10px;
  min-width: 0;
  padding: 12px;
}
.snapshot-header {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  align-items: center;
  gap: 10px;
  margin-bottom: 10px;
}
.snapshot-heading, .snapshot-controls { display: flex; align-items: center; gap: 8px; min-width: 0; }
.snapshot-mark { flex: none; object-fit: contain; }
.session-snapshot .snapshot-heading h2 { font-size: clamp(1rem, 3.2cqi, 1.22rem); color: var(--snapshot-ink); margin: 0; line-height: 1.23; }
.snapshot-heading p { color: var(--snapshot-muted); margin: 2px 0 0; font-size: .78rem; }
.snapshot-controls { grid-column: 1 / -1; display: flex; flex-wrap: wrap; gap: 6px; }
.snapshot-range, .snapshot-refresh, .snapshot-toggle {
  display: flex; align-items: center; gap: 5px; min-height: 36px; padding-inline: 8px;
  border: 1px solid var(--snapshot-line); border-radius: 6px; background: #fff; color: var(--snapshot-ink);
}
.snapshot-range { min-width: 0; max-width: 100%; }
.snapshot-range svg, .snapshot-refresh { flex: none; }
.snapshot-range select { min-width: 0; max-width: 100%; border: 0; padding: 4px 0; background: transparent; color: inherit; font: inherit; font-size: .82rem; }
.snapshot-refresh, .snapshot-toggle { cursor: pointer; font: inherit; font-size: .8rem; font-weight: 650; }
.snapshot-toggle .point-up { transform: rotate(180deg); }
.snapshot-refresh:disabled { cursor: wait; opacity: .55; }
.snapshot-links { display: flex; gap: 6px; flex-wrap: wrap; margin-bottom: 10px; }
.session-snapshot .snapshot-links > * {
  display: inline-flex; align-items: center; gap: 6px; min-height: 36px; padding: 4px 9px;
  color: #133f71; background: var(--snapshot-tint); border: 1px solid var(--snapshot-line);
  border-radius: 6px; font: inherit; font-weight: 650; font-size: .82rem; text-decoration: none; cursor: pointer;
}
.snapshot-links img { object-fit: contain; }
.snapshot-content, .snapshot-tile-grid { display: grid; gap: 6px; }
.snapshot-tile-grid { grid-template-columns: repeat(auto-fit, minmax(min(100%, 140px), 1fr)); }
.snapshot-tile {
  display: grid; align-content: start; gap: 3px; min-width: 0; padding: 9px;
  background: var(--snapshot-tint); color: var(--snapshot-ink); border: 1px solid var(--snapshot-line);
  border-radius: 6px; cursor: pointer; font: inherit; text-align: left;
}
.snapshot-tile span { display: flex; align-items: center; gap: 5px; font-size: .76rem; font-weight: 700; }
.snapshot-tile svg { flex: none; }
.snapshot-tile strong { margin-top: 2px; font-size: 1.1rem; }
.snapshot-tile small { font-size: .76rem; }
.snapshot-content details { min-width: 0; border: 1px solid var(--snapshot-line); border-radius: 7px; }
.snapshot-content summary { display: grid; grid-template-columns: auto minmax(0, 1fr) auto auto; align-items: center; gap: 8px; list-style: none; background: var(--snapshot-tint); color: var(--snapshot-ink); border-radius: 6px; padding: 8px; cursor: pointer; }
.snapshot-content summary::-webkit-details-marker { display: none; }
.session-snapshot :is(button, a, summary, select):focus-visible { outline: 2px solid #1b5d96; outline-offset: 2px; }
.session-snapshot .snapshot-content h3 { font-size: .9rem; line-height: 1.2; color: var(--snapshot-ink); margin: 0; }
.snapshot-summary { font-size: .78rem; font-weight: 600; }
.snapshot-chevron { grid-column: 4; }
.snapshot-content details[open] .snapshot-chevron { transform: rotate(180deg); }
.snapshot-details { padding: 7px; }
.snapshot-details dl { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 116px), 1fr)); gap: 6px; margin: 0; }
.snapshot-metric { border: 1px solid var(--snapshot-line); border-radius: 6px; min-width: 0; padding: 6px 8px; }
.snapshot-metric dt { font-size: .8rem; color: var(--snapshot-muted); }
.snapshot-metric dd { margin: 2px 0 0; color: var(--snapshot-ink); font-size: 1.1rem; line-height: 1.2; font-weight: 700; }
.snapshot-metric dd.snapshot-caption, .snapshot-description, .snapshot-message { color: var(--snapshot-muted); font-size: .76rem; font-weight: 400; line-height: 1.4; }
.snapshot-description { margin: 6px 2px 0; }
.snapshot-message { margin: 5px 0 1px; }
.snapshot-message.snapshot-error, .snapshot-summary.is-alert { color: #a42420; }
.snapshot-metric.is-alert, .snapshot-tile.is-alert { border-color: #e0a49f; background: #fff5f3; color: #8e2420; }
.snapshot-metric.is-alert dt, .snapshot-metric.is-alert dd { color: #743730; }
@container (max-width: 440px) {
  .snapshot-content summary { grid-template-columns: auto minmax(0, 1fr) auto; column-gap: 7px; row-gap: 3px; }
  .snapshot-chevron { grid-column: 3; grid-row: 1; }
  .snapshot-summary { grid-column: 2 / 4; }
}
</style>
