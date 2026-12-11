<template>
  <section>
    <button class="btn btn-secondary" type="button" @click="read" :disabled="busy">
      {{ busy ? 'Loading service report…' : report ? 'Refresh service report' : 'View service report' }}
    </button>
    <p v-if="error" role="alert">{{ error }}</p>
    <template v-if="report?.enabled">
      <p>
        {{ report.start }} through {{ report.end }} · {{ report.details.length }} AuricWell services ·
        {{ report.billingRows.length }} billing import lines in scope or missing a date
      </p>
      <p v-if="report.groupLinksAvailable === false">
        Grouped claim links are unavailable. The claims filter shows confirmed links only.
      </p>
      <p v-if="!report.hasImport">No billing import available for this comparison.</p>
      <label
        ><input type="checkbox" v-model="claimsOnly" /> Show only services linked to an AuricWell claim</label
      >
      <div class="report-table">
        <table>
          <caption>
            AuricWell services by provider and code
          </caption>
          <thead>
            <tr>
              <th>Provider</th>
              <th>Service</th>
              <th>Note status</th>
              <th>Visits</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="r in counts" :key="JSON.stringify([r.userId, r.serviceCode, r.noteStatus])">
              <td>{{ r.provider }}</td>
              <td>{{ r.serviceCode }}</td>
              <td>{{ r.noteStatus }}</td>
              <td>{{ r.count }}</td>
            </tr>
          </tbody>
        </table>
      </div>
      <details>
        <summary>Individual AuricWell services ({{ rows.length }})</summary>
        <div class="report-table">
          <table>
            <thead>
              <tr>
                <th>Service date</th>
                <th>Chart</th>
                <th>Provider</th>
                <th>Code</th>
                <th>Note status</th>
                <th>Claim linked</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="r in rows" :key="r.sessionId">
                <td>{{ r.serviceDate || 'Missing date' }}</td>
                <td>#{{ r.clientId }}</td>
                <td>{{ r.provider || 'Unverified' }}</td>
                <td>{{ r.serviceCode }}</td>
                <td>{{ r.noteStatus }}</td>
                <td>{{ r.hasClaim === null ? 'Unverified' : r.hasClaim ? 'Yes' : 'No' }}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </details>
      <details>
        <summary>TherapyNotes billing import comparison ({{ report.billingRows.length }})</summary>
        <div class="report-table">
          <table>
            <thead>
              <tr>
                <th>Import row</th>
                <th>Service date</th>
                <th>Chart</th>
                <th>Provider</th>
                <th>Code</th>
                <th>Import note</th>
                <th>Payroll eligibility</th>
                <th>AuricWell match</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="r in report.billingRows" :key="r.rowId">
                <td>{{ r.sourceRow || r.rowId }}</td>
                <td>{{ r.serviceDate || 'Missing date' }}</td>
                <td>{{ r.clientId || 'Unverified' }}</td>
                <td>{{ r.provider || 'Unverified' }}</td>
                <td>{{ r.serviceCode }}</td>
                <td>{{ r.noteStatus }}</td>
                <td>{{ r.payable ? 'Eligible' : 'Unpaid' }}</td>
                <td>
                  {{ r.comparison }} {{ r.sessionIds.map((id) => '#' + id).join(', ')
                  }}<small v-if="r.verifyExternalClaim"
                    >Check external submission evidence before sending the AuricWell claim.</small
                  >
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </details>
      <p v-for="e in report.exceptions" :key="e.draftId">
        Unlinked draft #{{ e.draftId }} · {{ e.serviceDate }} · {{ e.reason }}
      </p>
    </template>
  </section>
</template>
<script setup>
import { computed, ref } from 'vue';
import api from '../../services/api';
const props = defineProps({ periodId: { type: [Number, String], required: true } });
const report = ref(null),
  error = ref(''),
  busy = ref(false),
  claimsOnly = ref(false);
const rows = computed(() => (report.value?.details || []).filter((r) => !claimsOnly.value || r.hasClaim));
const counts = computed(() => {
  const groups = new Map();
  for (const r of rows.value) {
    const key = JSON.stringify([r.userId, r.serviceCode]);
    if (!groups.has(key))
      groups.set(key, {
        ...r,
        statuses: new Map([
          ['No note', 0],
          ['Draft', 0],
          ['Finalized', 0],
        ]),
      });
    const g = groups.get(key);
    g.statuses.set(r.noteStatus, (g.statuses.get(r.noteStatus) || 0) + 1);
  }
  return [...groups.values()]
    .sort(
      (a, b) =>
        (a.provider || '').localeCompare(b.provider || '') || a.serviceCode.localeCompare(b.serviceCode),
    )
    .flatMap((g) => [...g.statuses].map(([noteStatus, count]) => ({ ...g, noteStatus, count })));
});
async function read() {
  busy.value = true;
  error.value = '';
  try {
    report.value = (await api.get('/payroll/periods/' + props.periodId + '/auricwell-service-report')).data;
  } catch (e) {
    report.value = null;
    error.value = e.response?.data?.error?.message || 'Could not load the service report.';
  } finally {
    busy.value = false;
  }
}
</script>
<style scoped>
.report-table {
  overflow-x: auto;
  max-height: 24rem;
  overflow-y: auto;
}
table {
  border-collapse: collapse;
  width: 100%;
}
th,
td,
caption {
  padding: 0.4rem;
  text-align: left;
}
summary {
  cursor: pointer;
  padding: 0.5rem 0;
}
</style>
