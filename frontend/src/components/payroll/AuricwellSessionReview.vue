<template>
  <section v-if="data?.enabled || error" class="session-review card">
    <div class="heading">
      <h2>AuricWell session review</h2>
      <button type="button" class="btn btn-secondary" @click="load" :disabled="busy">Refresh comparison</button>
    </div>
    <p v-if="error" role="alert">{{ error }}</p>
    <template v-if="data?.enabled">
      <AuricwellServiceReport :period-id="periodId" :key="periodId" />
      <p v-if="data.locked">Posted AuricWell allocations for this pay period.</p>
      <p v-else>
        {{ data.items.filter((s) => s.decision).length }} of {{ data.items.length }} sessions reviewed.
        {{
          data.hasImport
            ? 'Billing report available for comparison.'
            : 'Waiting for this employer’s billing report. Draft decisions can be saved now.'
        }}
      </p>
      <p v-for="e in data.exceptions" :key="e.draftId">
        Draft #{{ e.draftId }} · {{ e.serviceDate }} · {{ e.reason }}
      </p>
      <p v-if="!data.items.length && !data.exceptions.length">No AuricWell sessions in this review.</p>
      <label v-if="data.items.length"
        >Find provider or session
        <input v-model="search" type="search" placeholder="Provider name or session number" />
      </label>
      <details v-for="s in filtered" :key="s.sessionId">
        <summary>
          {{ s.providerName || 'Provider #' + s.userId }} · {{ s.serviceDate?.slice(0, 10) }} ·
          {{ s.serviceCode }} · {{ s.clinicalStatus }} ·
          {{
            s.automaticMatch
              ? 'Skipped in AuricWell payroll · finalized in TherapyNotes'
              : labels[s.decision] || 'Needs review'
          }}
        </summary>
        <p>
          Session #{{ s.sessionId }}<template v-if="s.clientId"> · Chart #{{ s.clientId }}</template>
          <template v-if="s.documentedUnits"> · {{ s.documentedUnits }} documented billing units</template>
        </p>
        <template v-if="!data.locked">
          <p v-if="s.minuteBased && s.documentedMinutes">
            Documented service time · {{ s.documentedMinutes }} minutes
          </p>
          <p v-if="s.archivedDraftOnly">
            The saved draft is archived. Confirm that this service occurred before marking it payable.
          </p>
          <p v-if="s.previouslyPaid">
            Already allocated in period #{{ s.paidPeriodId }}. Correct a duplicate in the billing report before
            closing payroll.
          </p>
          <p v-if="s.siblings?.length">
            Other AuricWell sessions on this date for this chart and provider: {{ s.siblings.join(', ') }}
          </p>
          <p v-for="issue in s.problems" :key="issue">{{ issue }}</p>
          <p v-for="o in s.otherPay" :key="[o.kind, o.service_code, o.quantity, o.stamp].join('-')">
            Check {{ o.kind }} · {{ o.service_code || 'provider payment' }} · {{ o.quantity }}
          </p>
          <div v-if="s.candidates.length">
            <strong>Possible billing matches</strong>
            <ul>
              <li v-for="r in s.candidates" :key="r.id">
                Row #{{ r.id }} · Period #{{ r.periodId }} · {{ r.serviceDate || 'Missing date' }} ·
                {{ r.clientId ? 'Chart #' + r.clientId : 'Chart unconfirmed' }} · Provider #{{ r.userId || '?' }} ·
                {{ r.code }} · {{ r.units }} units · {{ r.payable ? 'Payable' : 'Unpaid' }}
              </li>
            </ul>
          </div>
          <form v-if="forms[s.sessionId] && !s.automaticMatch" @submit.prevent="save(s)">
            <label
              >Payroll decision
              <select v-model="forms[s.sessionId].disposition" required>
                <option disabled value="">Select a decision</option>
                <option v-if="!s.previouslyPaid" value="pay">Pay from AuricWell</option>
                <option v-if="!s.previouslyPaid && s.clinicalStatus !== 'Finalized'" value="defer">
                  Hold for note completion
                </option>
                <option v-if="!s.previouslyPaid && s.candidates.some((r) => r.payable)" value="import">
                  Covered by a billing row
                </option>
                <option v-if="s.previouslyPaid" value="distinct">New payroll items are separate services</option>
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
                  #{{ r.id }} · {{ r.code }} · {{ r.units }} units
                </option>
              </select>
            </label>
            <label
              v-if="
                forms[s.sessionId].disposition &&
                (forms[s.sessionId].disposition !== 'defer' || s.candidates.some((r) => r.payable))
              "
              class="confirm"
            >
              <input v-model="forms[s.sessionId].confirmDistinct" type="checkbox" required />
              I checked the service, units, billing rows and payroll history. This decision counts the session
              once.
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
const props = defineProps({ periodId: { type: [Number, String], required: true } });
const data = ref(null),
  error = ref(''),
  search = ref(''),
  forms = ref({}),
  busy = ref(false);
const labels = {
  pay: 'Pay from AuricWell',
  defer: 'Held until signed',
  import: 'Covered by billing',
  distinct: 'Previously paid; new items verified',
};
const filtered = computed(() =>
  (data.value?.items || []).filter((s) =>
    [s.providerName, s.userId, s.sessionId].join(' ').toLowerCase().includes(search.value.trim().toLowerCase()),
  ),
);
let sequence = 0;
function update(result) {
  data.value = result;
  forms.value = Object.fromEntries(
    result.items.map((s) => [
      s.sessionId,
      {
        disposition: s.decision || '',
        units: s.units ?? '',
        importRowId: s.importRowId || '',
        actualMinutes: s.actualMinutes ?? (s.minuteBased ? s.documentedMinutes : null) ?? '',
        jurisdiction: s.serviceContext?.wageFloorJurisdiction || '',
        floor: s.serviceContext?.minimumHourlyRate ?? '',
        format: s.serviceContext?.format || '',
        children: s.serviceContext?.children ?? '',
        caregivers: s.serviceContext?.caregivers ?? '',
        confirmDistinct: false,
      },
    ]),
  );
}
async function request(method, item = null) {
  const seq = ++sequence,
    pid = props.periodId;
  busy.value = true;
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
    if (seq === sequence) update(response.data);
  } catch (e) {
    if (seq === sequence)
      error.value =
        e.response?.data?.error?.message || 'Could not load or save this session review. Refresh the comparison.';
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
