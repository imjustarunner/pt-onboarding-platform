<template>
  <section v-if="data?.enabled || error" class="session-review card">
    <div class="heading">
      <h2>AuricWell session review</h2>
      <button type="button" class="btn btn-secondary" @click="load" :disabled="busy">
        Refresh comparison
      </button>
    </div>
    <p v-if="error" role="alert">{{ error }}</p>
    <template v-if="data?.enabled">
      <AuricwellServiceReport :period-id="periodId" :key="periodId" />
      <AuricwellSupplementalPreview :period-id="periodId" :key="supplementVersion" />
      <p v-if="data.locked">Posted AuricWell allocations for this pay period.</p>
      <p v-else>
        {{ pending.length }} services need review ·
        {{ data.items.length + (data.noNoteServices?.length || 0) }} services in the worklist.
        {{
          data.hasImport ? 'Compared with the billing report.' : 'Waiting for this employer’s billing report.'
        }}
      </p>
      <p v-if="!data.locked">{{ statusCounts }}</p>
      <label v-if="!data.locked"
        ><input type="checkbox" v-model="showAll" /> Show all services and saved decisions</label
      >
      <p v-for="e in data.exceptions" :key="e.draftId">
        Draft #{{ e.draftId }} · {{ e.serviceDate }} · {{ e.reason }}
      </p>
      <p v-if="!all.length && !data.exceptions.length">No AuricWell sessions in this review.</p>
      <label v-if="all.length"
        >Find provider or session
        <input v-model="search" type="search" placeholder="Provider name or session number" />
      </label>
      <details v-for="s in filtered" :key="s.sessionId">
        <summary>
          {{ s.providerName || 'Provider #' + s.userId }} · {{ s.serviceDate?.slice(0, 10) }} ·
          {{ s.clientReference || '' }} · {{ s.serviceCode }} · {{ s.clinicalStatus }} ·
          {{
            s.automaticMatch
              ? 'Covered by finalized TherapyNotes service'
              : s.needsAttention
                ? 'Needs review'
                : s.serviceContext?.payrollHoldReason === 'service_review' ? 'Held unpaid for payroll review' : labels[s.decision] || 'Needs review'
          }}
        </summary>
        <p>
          Session #{{ s.sessionId }}<template v-if="s.clientId"> · Chart #{{ s.clientId }}</template>
          <template v-if="s.documentedUnits"> · {{ s.documentedUnits }} documented billing units</template>
        </p>
        <p v-if="s.verifyPriorElection">
          Your saved quantity is preserved. Verify the billing or payroll overlap below, then save the
          decision to include this service.
        </p>
        <p v-if="s.policyDecision">
          {{
            s.decision === 'defer'
              ? 'Held by payroll until the note is complete. You can mark a payable draft explicitly.'
              : 'Included automatically from the finalized service.'
          }}
        </p>
        <template v-if="!data.locked && s.decision !== 'unpaid'">
          <p v-if="s.minuteBased && s.documentedMinutes">
            Documented service time · {{ s.documentedMinutes }} minutes
          </p>
          <p v-if="s.archivedDraftOnly">
            The saved draft is archived. Confirm that this service occurred before marking it payable.
          </p>
          <p v-if="s.previouslyPaid">
            Already allocated in period #{{ s.paidPeriodId }}. Correct a duplicate in the billing report
            before closing payroll.
          </p>
          <p v-if="s.siblings?.length">
            Other AuricWell sessions on this date for this chart and provider: {{ s.siblings.join(', ') }}
          </p>
          <div v-if="s.noteReview">
            <strong>Service notes on this encounter</strong>
            <ul>
              <li v-for="n in s.noteReview.notes" :key="n.id">
                Note #{{ n.id }} · {{ n.type || 'Type unrecorded' }} · {{ n.status }} ·
                {{ n.serviceDate || 'Note date unrecorded' }} · {{ n.serviceCode || 'Note code unrecorded' }} ·
                {{ n.userId === s.userId ? s.providerName : n.userId ? 'Provider #' + n.userId : 'Signer unrecorded' }}
                <span v-if="n.documentedUnits != null"> · Documented units {{ n.documentedUnits }}</span>
                <span v-if="n.nonBillable"> · Nonbillable</span>
              </li>
            </ul>
          </div>
          <p v-if="s.heldForReviewSincePeriod">
            Held unpaid in period #{{ s.heldForReviewSincePeriod }}. Check that period’s payroll, including carryover, before including this service.
          </p>
          <p v-if="s.noteReview && s.needsBillingLink">
            A payable billing row matches this visit. Link it to the verified encounter or reconcile the row in Raw Import, then refresh the comparison.
          </p>
          <p v-for="issue in s.problems" :key="issue">{{ issue }}</p>
          <p v-for="o in s.otherPay" :key="[o.kind, o.service_code, o.quantity, o.stamp].join('-')">
            Provider-level {{ o.kind }} · {{ o.service_code || 'all codes' }} · {{ o.quantity }}{{ o.kind === 'carryover' ? ' payroll units' : '' }}. Verify
            whether it includes this visit.
          </p>
          <p v-for="r in s.codingConflicts" :key="r.id">
            Payable import for this client on the same date has a different code · {{ describe(r) }}
          </p>
          <div v-if="s.candidates.length">
            <strong>Payable billing rows to compare</strong>
            <ul>
              <li v-for="r in s.candidates" :key="r.id">
                {{ describe(r) }}
                <span v-if="!r.clientId"> · Verify client identity before choosing this row.</span>
              </li>
            </ul>
          </div>
          <form v-if="forms[s.sessionId] && !s.automaticMatch" @submit.prevent="save(s)">
            <label
              >Payroll decision
              <select v-model="forms[s.sessionId].disposition" required @change="resetConfirmations(forms[s.sessionId])">
                <option disabled value="">Select a decision</option>
                <option v-if="!s.previouslyPaid && !(s.noteReview && s.problems?.length) && !(s.noteReview && s.needsBillingLink)" value="pay">Pay from AuricWell</option>
                <option v-if="!s.previouslyPaid && !(s.noteReview && s.needsBillingLink) && (s.canHoldForReview || s.clinicalStatus !== 'Finalized')" value="defer">
                  {{ s.canHoldForReview ? 'Hold unpaid for payroll review' : 'Hold for note completion' }}
                </option>
                <option v-if="!s.previouslyPaid && !(s.noteReview && s.problems?.length) && s.candidates.some((r) => r.payable)" value="import">
                  Covered by a billing row
                </option>
                <option v-if="s.previouslyPaid" value="distinct">
                  New payroll items are separate services
                </option>
              </select>
            </label>
            <label v-if="s.minuteBased && ['pay', 'import'].includes(forms[s.sessionId].disposition)"
              >Verified actual work minutes
              <input
                v-model.number="forms[s.sessionId].actualMinutes"
                type="number"
                min=".01"
                max="1440"
                step=".01"
                required
              />
              <span v-if="forms[s.sessionId].actualMinutes"
                >{{ forms[s.sessionId].actualMinutes }} payroll minutes</span
              >
            </label>
            <template v-if="forms[s.sessionId].disposition === 'pay'">
              <label v-if="!s.minuteBased"
                >Verified payroll units
                <input
                  v-model.number="forms[s.sessionId].units"
                  :readonly="Boolean(s.noteReview?.canVerifyOneVisit)"
                  type="number"
                  min=".01"
                  max="99999.99"
                  step=".01"
                  required
              /></label>
              <details>
                <summary>Actual-time compensation details</summary>
                <label v-if="!s.minuteBased"
                  >Verified work minutes
                  <input
                    v-model.number="forms[s.sessionId].actualMinutes"
                    type="number"
                    min=".01"
                    max="1440"
                    step=".01"
                /></label>
                <label
                  >Work jurisdiction <input v-model.trim="forms[s.sessionId].jurisdiction" maxlength="80"
                /></label>
                <label
                  >Applicable hourly wage floor
                  <input v-model.number="forms[s.sessionId].floor" type="number" min=".01" step=".01"
                /></label>
                <label
                  >Delivery
                  <select v-model="forms[s.sessionId].format">
                    <option value="">Unspecified</option>
                    <option value="in_person">In person</option>
                    <option value="virtual">Virtual</option>
                  </select></label
                >
                <label
                  >Children attending
                  <input v-model.number="forms[s.sessionId].children" type="number" min="0" step="1"
                /></label>
                <label
                  >Assigned caregivers
                  <input v-model.number="forms[s.sessionId].caregivers" type="number" min="1" step="1"
                /></label>
              </details>
            </template>
            <label v-if="forms[s.sessionId].disposition === 'import'"
              >Verified billing row
              <select v-model.number="forms[s.sessionId].importRowId" required>
                <option value="">Choose a row</option>
                <option v-for="r in s.candidates.filter((r) => r.payable)" :key="r.id" :value="r.id">
                  {{ describe(r) }}
                </option>
              </select>
            </label>
            <label v-if="s.noteReview && ['pay','import'].includes(forms[s.sessionId].disposition)" class="confirm">
              <input v-model="forms[s.sessionId].confirmOneVisit" type="checkbox" required />
              I verified that the listed notes document one visit for this provider, date and service code.
            </label>
            <label
              v-if="
                forms[s.sessionId].disposition &&
                (s.canHoldForReview || forms[s.sessionId].disposition !== 'defer' || s.candidates.some((r) => r.payable))
              "
              class="confirm"
            >
              <input v-model="forms[s.sessionId].confirmDistinct" type="checkbox" required />
              <span v-if="s.canHoldForReview && forms[s.sessionId].disposition === 'defer'">
                Hold this service at zero AuricWell pay for this run and bring it back for payroll review.
              </span>
              <span v-else-if="forms[s.sessionId].disposition === 'pay' && s.otherPay?.length">
                I checked the billing rows and payroll history, including the carryover or adjustments shown. This visit needs a separate AuricWell payment.
              </span>
              <span v-else>I checked the service, units, billing rows and payroll history. This decision counts the session once.</span>
            </label>
            <button class="btn btn-primary" :disabled="busy">Save decision</button>
          </form>
        </template>
      </details>
    </template>
  </section>
</template>
<script setup>
import { computed, ref, watch } from 'vue';
import api from '../../services/api';
import AuricwellServiceReport from './AuricwellServiceReport.vue';
import AuricwellSupplementalPreview from './AuricwellSupplementalPreview.vue';
const emit = defineEmits(['readiness', 'changed']);
const showAll = ref(false),
  supplementVersion = ref(0);
const describe = (r) =>
  [
    r.providerName,
    r.clientReference,
    r.serviceDate || 'Missing service date',
    r.code,
    r.units + (['H0031', 'H0032'].includes(r.code) ? ' minutes' : ' units'),
    r.status === 'FINALIZED' ? 'Finalized' : 'Payable draft',
    r.periodStatus === 'current' ? 'Current import' : 'Earlier period',
    r.sourceRow ? 'File line ' + r.sourceRow : 'Import entry ' + r.id,
  ].join(' · ');
const props = defineProps({ periodId: { type: [Number, String], required: true } });
const data = ref(null),
  error = ref(''),
  search = ref(''),
  forms = ref({}),
  busy = ref(false);
const labels = {
  pay: 'Included in AuricWell payroll',
  unpaid: 'Unpaid',
  defer: 'Held until signed',
  import: 'Covered by billing',
  distinct: 'Previously paid; new items verified',
};
const all = computed(() => [...(data.value?.items || []), ...(data.value?.noNoteServices || [])]);
const pending = computed(() => all.value.filter((s) => s.needsAttention ?? !s.decision));
const statusCounts = computed(() => {
  const counts = new Map([
    ['No note', 0],
    ['Draft', 0],
    ['Finalized', 0],
  ]);
  for (const s of all.value) counts.set(s.clinicalStatus, (counts.get(s.clinicalStatus) || 0) + 1);
  return [...counts].map(([label, count]) => label + ' ' + count).join(' · ');
});
const filtered = computed(() =>
  (showAll.value || data.value?.locked ? all.value : pending.value).filter((s) =>
    [s.providerName, s.clientReference, s.serviceCode, s.sessionId]
      .join(' ')
      .toLowerCase()
      .includes(search.value.trim().toLowerCase()),
  ),
);
function resetConfirmations(form) {
  form.confirmDistinct = false;
  form.confirmOneVisit = false;
}
let sequence = 0;
function update(result) {
  data.value = result;
  forms.value = Object.fromEntries(
    result.items.map((s) => [
      s.sessionId,
      {
        disposition: s.decision || '',
        units: s.units ?? (s.noteReview?.canVerifyOneVisit ? 1 : ''),
        importRowId: s.importRowId || '',
        actualMinutes: s.actualMinutes ?? (s.minuteBased ? s.documentedMinutes : null) ?? '',
        jurisdiction: s.serviceContext?.wageFloorJurisdiction || '',
        floor: s.serviceContext?.minimumHourlyRate ?? '',
        format: s.serviceContext?.format || '',
        children: s.serviceContext?.children ?? '',
        caregivers: s.serviceContext?.caregivers ?? '',
        confirmDistinct: false,
        confirmOneVisit: false,
      },
    ]),
  );
}
async function request(method, item = null) {
  const seq = ++sequence,
    pid = props.periodId;
  busy.value = true;
  emit('readiness', { periodId: pid, loading: true, ready: false });
  error.value = '';
  try {
    const url = '/payroll/periods/' + pid + '/auricwell-sessions';
    const response =
      method === 'get'
        ? await api.get(url)
        : await api.post(url, {
            ...forms.value[item.sessionId],
            sessionId: item.sessionId,
            evidence: item.evidence,
            lastRevision: item.lastRevision,
          });
    if (seq === sequence) {
      update(response.data);
      const count = response.data.locked ? 0 : pending.value.length + response.data.exceptions.length;
      emit('readiness', { periodId: pid, ready: !count, pendingCount: count, loading: false });
      if (method !== 'get') {
        supplementVersion.value++;
        emit('changed', { periodId: pid });
      }
    }
  } catch (e) {
    if (seq === sequence)
      error.value =
        e.response?.data?.error?.message ||
        'Could not load or save this session review. Refresh the comparison.';
    if (seq === sequence)
      emit('readiness', { periodId: pid, ready: false, loading: false, error: error.value });
  } finally {
    if (seq === sequence) busy.value = false;
  }
}
const load = () => request('get');
const save = (s) => request('post', s);
watch(
  () => props.periodId,
  () => {
    data.value = null;
    search.value = '';
    showAll.value = false;
    load();
  },
  { immediate: true },
);
</script>
<style scoped>
.session-review {
  padding: 1rem;
  margin: 1rem 0;
}
.heading,
.confirm {
  display: flex;
  align-items: center;
  gap: 0.75rem;
}
.heading {
  justify-content: space-between;
}
h2 {
  font-size: 1.2rem;
  margin: 0;
}
details {
  border-top: 1px solid #ccd4d7;
  padding: 0.7rem 0;
}
summary {
  cursor: pointer;
  font-weight: 600;
}
form,
label {
  display: grid;
  gap: 0.35rem;
}
form {
  gap: 0.75rem;
  max-width: 44rem;
}
input,
select {
  padding: 0.35rem;
}
form button {
  justify-self: start;
}
[role='alert'] {
  color: #8a291b;
}
</style>
