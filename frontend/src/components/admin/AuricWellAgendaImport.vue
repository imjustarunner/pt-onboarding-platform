<template>
  <section class="aw-agenda-import" aria-labelledby="aw-agenda-title">
    <h3 id="aw-agenda-title">Import {{ providerLabel || 'the provider' }}’s schedule</h3>
    <p>Paste the schedule, review client matches and locations, then book the appointments.</p>
    <p role="status" class="draft-status">{{ draft.label.value }} <button type="button" :disabled="draft.saving.value" @click="draft.ready.value ? draft.save() : draft.load()">Save draft</button></p>
    <p v-if="loading" role="status">Loading this provider’s caseload and booking options…</p>
    <p v-if="error && !rows.length" class="aw-error" role="alert">{{ error }}</p>
    <template v-if="options">
      <div class="aw-agenda-context">
        <label>How to schedule
          <select v-model="scheduleMode" :disabled="busy" @change="onPasteChange">
            <option value="as_sent">Schedule as pasted</option>
            <option value="recurring">Schedule as recurring</option>
          </select>
        </label>
        <label>Monday of the first week<input v-model="weekStart" type="date" :disabled="busy" @input="onPasteChange" /></label>
        <label v-if="scheduleMode === 'recurring'">Last appointment date<input v-model="untilDate" type="date" :min="weekStart" :disabled="busy" @input="invalidate" /></label>
        <label>Agenda time zone<input v-model="timeZone" type="text" placeholder="America/Denver" :disabled="busy" @input="invalidate" /></label>
      </div>
      <details>
        <summary>Defaults for fields missing from the paste</summary>
        <div class="aw-agenda-context">
        <label>Duration when no end time is pasted (minutes)<input v-model="defaults.durationMinutes" type="number" min="5" max="240" placeholder="Choose a duration" :disabled="busy" @input="invalidate" /></label>
        <label>Service for pasted rows<AgendaSearchSelect v-model="defaults.tenantServiceId" label="Default service" :options="serviceChoices" :disabled="busy" @change="invalidate" /></label>
        <label>Location for pasted rows<AgendaSearchSelect v-model="defaults.serviceLocationId" label="Default location" :options="locationChoices" :disabled="busy" @change="invalidate" /></label>
        <label>Care setting<select v-model="defaults.modality" :disabled="busy" @change="invalidate"><option value="">Choose a setting</option><option value="IN_PERSON">In person</option><option value="TELEHEALTH">Telehealth</option></select></label>
        </div>
      </details>
      <label class="aw-paste-label">Schedule paste
        <textarea v-model="text" rows="7" :disabled="busy" placeholder="Monday | 09:00 | 09:50 | Client name&#10;Tuesday | 1:00 PM | 1:50 PM | Another client" @input="onPasteChange" />
      </label>
      <p class="aw-agenda-hint">Paste dates, times, client names or initials, service codes, and locations. School visits use the client’s school and assigned day. Booking reserves the school place automatically; old planning times do not need to match. Office visits use an available room already assigned to the provider when one covers the visit.</p>
      <p v-if="scheduleMode === 'recurring'" class="aw-agenda-hint">Consistent weekly, two-week, or four-week patterns become series through the last appointment date. Review each frequency and the dates it will book.</p>
      <button type="button" :disabled="busy || !text.trim() || !weekStart || (scheduleMode === 'recurring' && !untilDate)" @click="previewPaste">{{ previewing ? 'Reading agenda…' : 'Read pasted agenda' }}</button>
      <button type="button" :disabled="busy" @click="loadOptions(true)">Refresh provider options</button>

      <template v-if="rows.length">
        <h4>Review appointments</h4>
        <p>Repeated names are grouped before chart matching. Choose the chart once for that series when a name is unclear. Review each visit before booking.</p>
        <p class="aw-agenda-summary" role="status">{{ settingCounts.telehealth }} telehealth rows · {{ settingCounts.inPerson }} in-person rows · {{ settingCounts.unresolved }} without a setting. Plain “Telehealth” in the paste uses the client’s home; explicit away-from-home locations are preserved. Check the source before changing a visit to a school.</p>
        <div class="aw-review-tools">
          <div class="aw-agenda-context">
            <label>Find rows<input v-model="rowQuery" type="search" :disabled="busy" placeholder="Client name, code, or location" @input="clearSelection" /></label>
            <label>Appointment date<select v-model="dateFilter" :disabled="busy" @change="clearSelection"><option value="">All dates</option><option v-for="date in rowDates" :key="date" :value="date">{{ date }}</option></select></label>
            <label>Client’s school<AgendaSearchSelect v-model="schoolFilter" label="Filter by school" placeholder="Search schools" :options="schoolChoices" :disabled="busy" @change="clearSelection" /></label>
            <label>Setting to review<select v-model="settingFilter" :disabled="busy" @change="clearSelection"><option value="">All settings</option><option value="TELEHEALTH">Telehealth</option><option value="IN_PERSON">In person</option><option value="unresolved">No setting selected</option></select></label>
          </div>
          <p>{{ visibleRows.length }} of {{ rows.length }} rows shown. Selecting rows below is for bulk changes; Include controls which visits will be booked. Changing a filter clears the selection.</p>
          <button type="button" :disabled="busy || !visibleRows.length" @click="selectVisible">Select shown rows</button>
          <button type="button" :disabled="busy || !selectedRowIds.length" @click="clearSelection">Clear selection</button>
          <div class="aw-agenda-context">
            <label>Service for selected rows<AgendaSearchSelect v-model="bulkServiceId" label="Bulk service" placeholder="Keep each service" :options="serviceChoices" :disabled="busy" /></label>
            <label>Location for selected rows<AgendaSearchSelect v-model="bulkLocationId" label="Bulk location" placeholder="Search school or service location" :options="locationChoices" :disabled="busy" /></label>
          </div>
          <button type="button" :disabled="busy || !selectedRowIds.length || (!bulkServiceId && !bulkLocationId)" @click="applyBulk">Apply to {{ selectedRowIds.length }} selected rows</button>
          <p v-if="bulkMessage" role="status">{{ bulkMessage }}</p>
        </div>
        <div class="aw-agenda-table-wrap">
          <table>
            <thead><tr><th>Select</th><th>Include</th><th>Client</th><th>Date</th><th>Start / end</th><th>Service / location</th><th>Setting</th><th>Repeat</th><th>Review</th></tr></thead>
            <tbody>
              <tr v-for="{ row, index } in visibleRows" :key="row.rowId" :class="{ 'aw-row-excluded': row.include === false }">
                <td><input v-model="selectedRowIds" type="checkbox" :value="row.rowId" :aria-label="`Select row ${index + 1} for bulk changes`" :disabled="busy" /></td>
                <td><input v-model="row.include" type="checkbox" :aria-label="`Include row ${index + 1}`" :disabled="busy" @change="invalidate" /></td>
                <td><span class="aw-source">{{ row.clientInput || row.sourceLine || `Row ${index + 1}` }}</span><AgendaSearchSelect v-model="row.clientId" :label="`Client for row ${index + 1}`" placeholder="Search existing clients" :options="clientsFor(row)" :disabled="busy" @change="onClientChange(row)" /><small>{{ schoolGrade(options.clients.find(client => Number(client.id) === Number(row.clientId))) }}</small></td>
                <td><input v-model="row.date" type="date" :aria-label="`Date for row ${index + 1}`" :disabled="busy" @input="invalidate" /></td>
                <td><input v-model="row.startTime" type="time" :aria-label="`Start for row ${index + 1}`" :disabled="busy" @input="invalidate" /><input v-model="row.endTime" type="time" :aria-label="`End for row ${index + 1}`" :disabled="busy" @input="invalidate" /><small v-if="row.durationMinutes">{{ row.durationMinutes }} minutes in last preview</small></td>
                <td><small v-if="row.serviceCodeInput || row.locationInput">{{ [row.serviceCodeInput, row.locationInput].filter(Boolean).join(' · ') }}</small><AgendaSearchSelect v-model="row.tenantServiceId" :label="`Service for row ${index + 1}`" placeholder="Search services" :options="serviceChoices" :disabled="busy" @change="onServiceChange(row)" /><AgendaSearchSelect v-model="row.serviceLocationId" :label="`Location for row ${index + 1}`" placeholder="Search locations" :options="locationChoices" :disabled="busy" @change="onLocationChange(row)" /><small v-if="schoolFor(row)">School place is assigned automatically. The appointment determines the time.</small></td>
                <td><select v-model="row.modality" :aria-label="`Setting for row ${index + 1}`" :disabled="busy" @change="invalidate"><option value="">Choose</option><option value="IN_PERSON">In person</option><option value="TELEHEALTH">Telehealth</option></select></td>
                <td>
                  <select v-if="scheduleMode === 'recurring'" v-model="row.recurrence" :aria-label="`Repeat for row ${index + 1}`" :disabled="busy" @change="onRecurrenceChange(row)"><option value="">Choose repeat</option><option value="ONCE">Once</option><option value="WEEKLY">Weekly</option><option value="BIWEEKLY">Every two weeks</option><option value="EVERY_4_WEEKS">Every four weeks</option></select>
                  <span v-else>Once</span>
                  <small v-if="scheduleMode === 'recurring' && row.recurrence === 'ONCE' && row.recurrenceSource === 'default'">No repeating pattern found in the paste.</small>
                  <details v-if="row.occurrenceDates?.length > 1"><summary>{{ row.occurrenceDates.length }} dates</summary><small v-for="date in row.occurrenceDates" :key="date">{{ date }}</small></details>
                  <small v-if="row.pastedDates?.length > 1">{{ row.pastedDates.length }} visits in the paste</small>
                </td>
                <td><span v-if="row.changed">Changed — check appointments again</span><span v-else>{{ row.status === 'blocked' ? 'Needs review' : row.status === 'existing' ? 'Already scheduled — skipped' : row.status === 'duplicate' ? 'Repeated paste — skipped' : 'Ready in last preview' }}</span><p v-for="message in row.changed ? [] : row.errors || []" :key="message" class="aw-error">{{ message }}</p><p v-for="message in row.warnings || []" :key="message" class="aw-warning">{{ message }}</p><small v-if="row.replacesSchoolHold">Uses this client’s standing school place. The booked time appears in SchoolCareBridge.</small><small v-if="row.schoolSlotWillBeAssigned">A standing school place will be reserved for this client on the booked weekday. Canceling a visit keeps that place.</small><small v-for="room in row.officeRooms || []" :key="room.date">{{ room.date }} · {{ room.label }} available at preview</small><small v-if="row.existingCount">{{ row.existingCount }} existing appointment(s) kept</small></td>
              </tr>
            </tbody>
          </table>
        </div>
        <button type="button" :disabled="busy || !rows.some(row => row.include !== false)" @click="previewReviewed">{{ previewing ? 'Checking appointments…' : 'Check reviewed appointments' }}</button>
        <div v-if="summary" class="aw-agenda-summary" role="status">{{ summary.newAppointments }} new appointments · {{ summary.existingAppointments }} already scheduled · {{ summary.blockedRows }} blocked {{ summary.blockedRows === 1 ? 'row' : 'rows' }}<template v-if="summary.telehealthAppointments != null"> · {{ summary.telehealthAppointments }} telehealth appointments</template><template v-if="summary.sameDayWarning"> · Same-day services require acknowledgment</template>.</div>
        <p v-if="rows.length && !previewToken" class="aw-agenda-hint">Check the reviewed appointments again after making changes. The final preview expires after 15 minutes.</p>
        <label v-if="summary?.sameDayWarning" class="aw-agenda-check"><input v-model="acknowledgeSameDay" type="checkbox" :disabled="busy" />I reviewed the same-day services. No billing modifier will be applied automatically.</label>
        <label class="aw-agenda-check"><input v-model="confirmed" type="checkbox" :disabled="busy || !previewToken" />I reviewed the clients, dates (including earlier visits), times, locations, and recurrence. Create missing school/day assignments and school appointment connections shown above, book the visits, and use normal scheduling notifications.</label>
        <button type="button" class="aw-create" :disabled="busy || !previewToken || !confirmed || (summary?.sameDayWarning && !acknowledgeSameDay)" @click="commit">{{ saving ? 'Scheduling appointments…' : `Create reviewed appointments${summary ? ` (${summary.newAppointments} new)` : ''}` }}</button>
        <p v-if="saving && progress" role="status">{{ progress }}</p>
      </template>
      <div v-if="result || (error && rows.length)" ref="feedback" class="aw-agenda-result" :class="{ 'aw-warning': error || !result?.complete }" :role="error || result?.complete === false ? 'alert' : 'status'" tabindex="-1">
        <p v-if="error" class="aw-error">{{ error }}</p>
        <template v-if="result">
        <p v-if="result.complete">Scheduled {{ result.createdCount }} new appointments; kept {{ result.existingCount }} existing appointments.</p>
        <p v-if="!result.complete"><strong>Scheduling paused.</strong> {{ result.confirmedSavedCount }} appointments confirmed in the app, including {{ result.existingCount }} already scheduled visits skipped.</p>
        <p v-if="result.uncertain">The last request’s outcome could not be confirmed. Recheck this same agenda to find saved appointments and skip them automatically before continuing.</p>
        <p v-if="result.duplicatePastedAppointments">{{ result.duplicatePastedAppointments }} repeated pasted visits skipped automatically.</p>
        <p v-if="result.complete && (result.officeRoomsBooked || result.officeVisitsWithoutRoom)">Office visits · {{ result.officeRoomsBooked }} with a room · {{ result.officeVisitsWithoutRoom }} at the building without a room.</p>
        <template v-if="result.appointments?.some(appointment=>appointment.schedulingWarnings?.length)"><p>Saved appointments with tasks needing attention:</p><ul><li v-for="warning in [...new Set(result.appointments.flatMap(appointment=>appointment.schedulingWarnings||[]))]" :key="warning">{{warning}}</li></ul></template>
        <template v-if="!result.complete"><p>{{ result.error }}</p><p>{{ result.message }}</p><p v-if="result.savedAppointmentIds?.length">Saved appointment IDs: {{ result.savedAppointmentIds.join(', ') }}</p></template>
        </template>
      </div>
    </template>
  </section>
</template>

<script setup>
import AgendaSearchSelect from './AuricWellAgendaSearchSelect.vue';
import {serviceLocationDisplay} from '../../utils/serviceLocationDisplay.js';
import {useSchedulingDraft} from '../../composables/useSchedulingDraft.js';
import {normalizeGradeToStandard} from '../../utils/clientGrade.js';
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue';
import sharedApi from '../../services/api';
import { transitionRequestScope } from '../../utils/transitionRequestScope.js';
const props = defineProps({ agencyId: { type: [Number, String], required: true }, providerId: { type: [Number, String], required: true }, providerLabel: { type: String, default: '' } });
const emit = defineEmits(['saved', 'busy']);
const api = transitionRequestScope(sharedApi, () => props.agencyId);
const options = ref(null), loading = ref(false), previewing = ref(false), saving = ref(false), error = ref(''), progress = ref('');
const feedback=ref(null);
async function revealFeedback(){await nextTick();feedback.value?.focus?.({preventScroll:true});feedback.value?.scrollIntoView?.({block:'center',behavior:'smooth'});}
const weekStart = ref(''), scheduleMode = ref('as_sent'), untilDate = ref(''), timeZone = ref(''), text = ref(''), rows = ref([]), summary = ref(null), previewToken = ref(null), confirmed = ref(false), acknowledgeSameDay = ref(false), result = ref(null);
const defaults = ref({ durationMinutes: '', tenantServiceId: '', serviceLocationId: '', modality: '', recurrence: 'ONCE' });
const selectedRowIds = ref([]), rowQuery = ref(''), dateFilter = ref(''), schoolFilter = ref(null), settingFilter = ref('');
const bulkLocationId = ref(null), bulkServiceId = ref(null), bulkMessage = ref('');
const serviceChoices = computed(() => (options.value?.services || []).map(service => ({ id: service.id, label: `${service.name} · ${service.serviceCode} · ${service.modality || 'Any setting'}` })));
const locationChoices = computed(() => (options.value?.locations || []).map(location => ({ id: location.id,
  label: [serviceLocationDisplay(location), location.billing_office_name || location.street_address, location.city, `#${location.id}`].filter(Boolean).join(' · '),
  searchText: location.name })));
const schoolChoices = computed(() => [...new Map((options.value?.locations || []).filter(location => location.schoolId).map(location => [Number(location.schoolId), { id: Number(location.schoolId), label: location.name }])).values()]);
const rowDates = computed(() => [...new Set(rows.value.map(row => row.date).filter(Boolean))].sort());
const settingCounts = computed(() => ({ telehealth: rows.value.filter(row => row.include !== false && row.modality === 'TELEHEALTH').length,
  inPerson: rows.value.filter(row => row.include !== false && row.modality === 'IN_PERSON').length,
  unresolved: rows.value.filter(row => row.include !== false && !row.modality).length }));
const normalizeSearch = value => String(value || '').normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase();
const visibleRows = computed(() => rows.value.map((row, index) => ({ row, index })).filter(({ row }) => {
  const client = options.value?.clients.find(client => Number(client.id) === Number(row.clientId));
  const location = options.value?.locations.find(location => Number(location.id) === Number(row.serviceLocationId));
  const schoolIds = [...(client?.schoolIds || []), ...(client?.schools || []).map(school => school.id),
    ...(options.value?.schoolSlots || []).filter(slot => Number(slot.clientId) === Number(row.clientId)).map(slot => slot.schoolId), location?.schoolId];
  return (!dateFilter.value || row.date === dateFilter.value) && (!schoolFilter.value || schoolIds.some(id => Number(id) === Number(schoolFilter.value)))
    && (!settingFilter.value || (settingFilter.value === 'unresolved' ? !row.modality : row.modality === settingFilter.value))
    && normalizeSearch(`${row.clientInput} ${client?.label || ''} ${row.serviceCodeInput || ''} ${row.locationInput || ''} ${location?.name || ''}`).includes(normalizeSearch(rowQuery.value).trim());
}));
function clearSelection() { selectedRowIds.value = []; bulkMessage.value = ''; }
function selectVisible() { selectedRowIds.value = visibleRows.value.map(({ row }) => row.rowId); bulkMessage.value = ''; }
function markChanged(row) { row.changed = true; invalidate(); }
function applyBulk() {
  if (busy.value) return;
  const ids = new Set(selectedRowIds.value), targets = visibleRows.value.filter(({ row }) => ids.has(row.rowId));
  for (const { row } of targets) {
    if (bulkLocationId.value) { row.serviceLocationId = bulkLocationId.value; onLocationChange(row); }
    if (bulkServiceId.value) { row.tenantServiceId = bulkServiceId.value; row.serviceOverride = true; }
    markChanged(row);
  }
  bulkMessage.value = `Updated ${targets.length} rows. Check reviewed appointments to validate each client, school assignment, time, and service before booking.`;
}
const busy = computed(() => loading.value || previewing.value || saving.value);
watch(busy, value => emit('busy', value), { flush: 'sync' });
let requestId = 0;
const contextKey = () => `${Number(props.agencyId)}:${Number(props.providerId)}`;
const schoolFor = row => options.value?.locations.find(location => Number(location.id) === Number(row.serviceLocationId))?.schoolId || null;
function schoolGrade(client) {
  const schools=client?.schoolLabels || (client?.schools || []).map(s=>s.name).filter(Boolean);
  const grade=normalizeGradeToStandard(client?.grade)||client?.grade;
  return [...schools,grade!=null&&grade!==''?`Grade ${grade}`:''].filter(Boolean).join(' · ');
}
function clientsFor(row) {
  const ids = row.clientCandidateIds || [];
  return [...options.value.clients].sort((a, b) => Number(ids.includes(b.id)) - Number(ids.includes(a.id))).map(client => ({ ...client, label: [client.label,schoolGrade(client),`#${client.id}`].filter(Boolean).join(' · ') }));
}
function onClientChange(row) {
  row.schoolSlotId = null;
  if (schoolFor(row)) row.serviceLocationId = null;
  markChanged(row);
}
function onServiceChange(row) { row.serviceOverride = true; markChanged(row); }
function onRecurrenceChange(row) { row.recurrenceSource = 'manual'; markChanged(row); }
function onLocationChange(row) {
  row.schoolSlotId = null;
  row.locationOverride = !!row.serviceLocationId;
  const location = options.value?.locations.find(location => Number(location.id) === Number(row.serviceLocationId));
  row.modality = location ? (['02', '10'].includes(String(location.placeOfService).padStart(2, '0')) ? 'TELEHEALTH' : 'IN_PERSON') : '';
  const service = options.value?.services.find(service => Number(service.id) === Number(row.tenantServiceId));
  if (service?.modality && !['EITHER', row.modality].includes(service.modality)) row.tenantServiceId = null;
  markChanged(row);
}
function invalidate() { previewToken.value = null; confirmed.value = false; acknowledgeSameDay.value = false; }
function onPasteChange() { clearSelection(); rowQuery.value = ''; dateFilter.value = ''; schoolFilter.value = null; settingFilter.value = ''; invalidate(); rows.value = []; summary.value = null; result.value = null; }
function payload(reviewed) {
  return { agencyId: Number(props.agencyId), providerId: Number(props.providerId), weekStart: weekStart.value, scheduleMode: scheduleMode.value, untilDate: untilDate.value || undefined, timeZone: timeZone.value.trim(), defaults: { ...defaults.value },
    ...(reviewed ? { rows: rows.value.filter(row => row.include !== false).map(row => ({ ...row, schoolSlotId: null })) } : { text: text.value }) };
}
function showError(exception) { error.value = exception?.response?.data?.error?.message || exception?.message || 'The agenda could not be checked.'; }
const draft=useSchedulingDraft({
 context:()=>({agencyId:Number(props.agencyId),providerId:Number(props.providerId),url:'/auricwell-agenda-import/draft'}),
 snapshot:()=>({text:text.value,rows:rows.value,weekStart:weekStart.value,untilDate:untilDate.value,scheduleMode:scheduleMode.value,timeZone:timeZone.value,defaults:defaults.value,result:result.value}),
 restore:value=>{text.value=value.text||'';rows.value=Array.isArray(value.rows)?value.rows:[];weekStart.value=value.weekStart||'';untilDate.value=value.untilDate||'';scheduleMode.value=value.scheduleMode||'as_sent';timeZone.value=value.timeZone||timeZone.value;defaults.value={...defaults.value,...value.defaults};result.value=value.result||null;summary.value=null;invalidate();}
});
async function loadOptions(preserveInput = false) {
  await draft.save();
  const preserve = preserveInput === true;
  const id = ++requestId, key = contextKey();
  error.value = ''; invalidate();
  if (!preserve) {
    clearSelection(); rowQuery.value = ''; dateFilter.value = ''; schoolFilter.value = null; settingFilter.value = ''; bulkLocationId.value = null; bulkServiceId.value = null;
    options.value = null; text.value = ''; weekStart.value = ''; untilDate.value = ''; scheduleMode.value = 'as_sent'; rows.value = []; summary.value = null; result.value = null;
    defaults.value = { durationMinutes: '', tenantServiceId: '', serviceLocationId: '', modality: '', recurrence: 'ONCE' };
  }
  loading.value = false;
  if (!Number(props.agencyId) || !Number(props.providerId)) return;
  loading.value = true;
  try {
    const { data } = await api.get('/auricwell-agenda-import/options', { params: { agencyId: Number(props.agencyId), providerId: Number(props.providerId) } });
    if (id !== requestId || key !== contextKey()) return;
    options.value = data; if (!preserve || !timeZone.value) timeZone.value = data.timeZone || '';
    if(!preserve) await draft.load();
  } catch (exception) { if (id === requestId) showError(exception); }
  finally { if (id === requestId) loading.value = false; }
}
async function preview(reviewed) {
  if (busy.value) return;
  const key = contextKey(), input = payload(reviewed);
  error.value = ''; result.value = null; invalidate(); previewing.value = true;
  try {
    const { data } = await api.post('/auricwell-agenda-import/preview', input, { timeout: 180000 });
    if (key !== contextKey()) return;
    clearSelection(); rows.value = data.rows.map(row => ({ ...row, recurrence: row.recurrence || 'ONCE', include: true })); summary.value = data.summary; previewToken.value = data.previewToken;
  } catch (exception) { if (key === contextKey()) showError(exception); }
  finally { previewing.value = false;if(error.value && key===contextKey()) await revealFeedback(); }
}
const previewPaste = () => preview(false), previewReviewed = () => preview(true);
async function commit() {
  if (busy.value || !confirmed.value || !previewToken.value) return;
  const key = contextKey(), input = { ...payload(true), previewToken: previewToken.value, confirm: true, acknowledgeSameDayServices: acknowledgeSameDay.value };
  error.value = ''; result.value = null; saving.value = true;
  progress.value = `Checking the next appointments… ${summary.value?.existingAppointments || 0} already scheduled; matching visits will be skipped.`;
  const appointments = new Map(), savedIds=new Set();
  try {
    let data;
    do {
      ({ data } = await api.post('/auricwell-agenda-import/commit', input, { timeout: 300000 }));
      for (const appointment of data.appointments || []) appointments.set(appointment.id, appointment);
      for(const id of data.savedAppointmentIds || []) savedIds.add(Number(id));
      if (key !== contextKey()) return;
      progress.value = `${data.createdSoFarCount ?? [...appointments.values()].filter(a=>!a.existing).length} new appointments saved · ${data.reusedSoFarCount ?? [...appointments.values()].filter(a=>a.existing).length} already scheduled · ${data.remainingCount ?? Math.max(0,(data.totalCount || summary.value?.appointments || 0)-appointments.size)} remaining to check. Keep this page open.`;
      if (data.hasMore && !data.continuationToken) throw new Error('The next batch needs a fresh preview. Saved appointments are retained.');
      if (data.hasMore) input.previewToken = data.continuationToken;
    } while (data.hasMore);
    const all = [...appointments.values()];
    for(const appointment of all) savedIds.add(Number(appointment.id));
    result.value = { ...data, appointments: all, createdCount: all.filter(item => !item.existing).length, existingCount: all.filter(item => item.existing).length,
      savedAppointmentIds:[...savedIds],confirmedSavedCount:savedIds.size,
      officeRoomsBooked: all.filter(item => item.officeVisit && item.roomReserved).length,
      officeVisitsWithoutRoom: all.filter(item => item.officeVisit && !item.roomReserved).length };
    emit('saved', { ...result.value, agencyId: input.agencyId, providerId: input.providerId });
    invalidate();
  } catch (exception) { if (key === contextKey()) {
    showError(exception);
    for(const appointment of appointments.values())savedIds.add(Number(appointment.id));
    for(const id of exception.response?.data?.savedAppointmentIds || exception.response?.data?.createdAppointmentIds || [])savedIds.add(Number(id));
    result.value={complete:false,appointments:[...appointments.values()],confirmedSavedCount:savedIds.size,savedAppointmentIds:[...savedIds],existingCount:[...appointments.values()].filter(item=>item.existing).length,uncertain:true};
    invalidate();
  } }
  finally { saving.value = false; progress.value = '';if(key===contextKey()) await revealFeedback(); }
}
watch(() => [props.agencyId, props.providerId], loadOptions, { immediate: true });
onBeforeUnmount(() => { requestId += 1; emit('busy', false); });
</script>

<style scoped>
.aw-agenda-import{margin-top:20px;padding:20px;border:1px solid var(--border-color,#d2dfd7);border-radius:12px}.aw-agenda-import p{line-height:1.55}.aw-agenda-context{display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:12px;margin:18px 0}.aw-agenda-import label{display:grid;gap:6px;font-weight:600;font-size:.9rem}.aw-agenda-import input,.aw-agenda-import select,.aw-agenda-import textarea{font:inherit;padding:9px;border:1px solid var(--border-color,#b8c8bf);border-radius:6px;background:var(--bg-primary,#fff);color:inherit;min-width:0}.aw-paste-label textarea{width:100%;box-sizing:border-box}.aw-agenda-hint{font-size:.85rem;color:var(--text-secondary,#52665e)}button{padding:10px 16px;border:1px solid #698b76;border-radius:7px;background:var(--bg-primary,#fff);color:inherit;font:inherit;cursor:pointer}button:disabled{opacity:.5;cursor:default}.aw-create{background:#245441;color:white;margin-top:10px}.aw-review-tools{padding:14px;background:var(--bg-secondary,#f0f5f2);border-radius:8px}.aw-review-tools p{font-size:.85rem}.aw-review-tools button{margin-right:8px}.aw-agenda-table-wrap{overflow:auto;margin:16px 0}table{width:100%;border-collapse:collapse;font-size:.85rem}th,td{text-align:left;vertical-align:top;border-bottom:1px solid var(--border-color,#d2dfd7);padding:10px;min-width:100px}th:first-child,td:first-child{min-width:40px}td input,td select{display:block;width:100%;box-sizing:border-box;margin-bottom:7px}td select{min-width:160px}td :deep(.agenda-search-select){margin:7px 0;min-width:200px}td :deep(.agenda-search-select input){margin:0}td input[type=checkbox]{width:auto}.aw-source{display:block;max-width:220px;overflow-wrap:anywhere;margin-bottom:7px}.aw-error{color:var(--danger,#a32626);font-size:.85rem}.aw-warning{color:var(--warning-text,#8b5516);font-size:.85rem}.aw-agenda-summary,.aw-agenda-result{margin:14px 0;padding:12px;border-radius:8px;background:var(--bg-secondary,#f0f5f2)}.aw-agenda-check{display:flex!important;align-items:flex-start;gap:9px!important;margin:14px 0;line-height:1.5}.aw-agenda-check input{margin-top:4px}.aw-row-excluded{opacity:.5}small{display:block;line-height:1.4}
</style>
