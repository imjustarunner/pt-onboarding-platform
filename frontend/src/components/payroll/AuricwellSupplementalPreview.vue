<template>
  <section>
    <button class="btn btn-secondary" type="button" :disabled="busy" @click="load">
      Preview supplemental services
    </button>
    <p v-if="error" role="alert">{{ error }}</p>
    <template v-if="report?.enabled">
      <p>
        {{ report.start }} through {{ report.end }} ·
        {{
          report.hasImport
            ? 'Compared with billing import #' + report.baselineImportId
            : 'Billing import missing'
        }}
      </p>
      <p v-if="report.unlinkedDrafts">{{ report.unlinkedDrafts }} unlinked drafts need review.</p>
      <table>
        <caption>
          Supplemental service preview
        </caption>
        <thead>
          <tr>
            <th scope="col">Payroll outcome</th>
            <th scope="col">Services</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="[label, count] in totals" :key="label">
            <td>{{ label }}</td>
            <td>{{ count }}</td>
          </tr>
        </tbody>
      </table>
      <button type="button" class="btn btn-secondary" :disabled="busy" @click="download">
        Download comparison CSV
      </button>
      <p>
        Use the included quantities to prepare a separate payroll. The comparison shows services and
        exclusions. Gross pay and disbursement are separate steps.
      </p>
    </template>
  </section>
</template>
<script setup>
import { computed, ref, watch } from 'vue';
import api from '../../services/api';
const props = defineProps({ periodId: { type: [String, Number], required: true } });
const report = ref(null),
  error = ref(''),
  busy = ref(false);
let version = 0;
const totals = computed(() => {
  const counts = new Map();
  for (const row of report.value?.rows || []) counts.set(row.outcome, (counts.get(row.outcome) || 0) + 1);
  return [...counts];
});
watch(
  () => props.periodId,
  () => {
    version++;
    report.value = null;
    error.value = '';
    busy.value = false;
  },
);
async function load() {
  const seq = ++version;
  error.value = '';
  busy.value = true;
  report.value = null;
  try {
    const { data } = await api.get('/payroll/periods/' + props.periodId + '/auricwell-service-report', {
      params: { view: 'supplemental' },
    });
    if (seq === version) report.value = data;
  } catch (e) {
    if (seq === version)
      error.value =
        e.response?.data?.error?.message || 'Could not compare these services with the billing import.';
  } finally {
    if (seq === version) busy.value = false;
  }
}
function download() {
  const rows = [
    [
      'Period',
      'Baseline import',
      'Service',
      'Provider',
      'Client reference',
      'Service date',
      'Code',
      'Clinical status',
      'Payroll outcome',
      'Supplemental quantity',
      'Measure',
    ],
    ...report.value.rows.map((r) => [
      props.periodId,
      report.value.baselineImportId,
      r.sessionId,
      r.provider,
      r.clientReference,
      r.serviceDate,
      r.serviceCode,
      r.clinicalStatus,
      r.outcome,
      r.quantity,
      r.measure,
    ]),
  ];
  const cell = (value) => {
    const raw = String(value ?? '');
    const safe = /^\s*[=+@-]|^[\t\r\n]/.test(raw) ? "'" + raw : raw;
    return '"' + safe.replaceAll('"', '""') + '"';
  };
  const csv = rows.map((r) => r.map(cell).join(',')).join('\r\n');
  const url = URL.createObjectURL(new Blob(['\uFEFF', csv], { type: 'text/csv;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = 'auricwell-supplemental-comparison-' + props.periodId + '.csv';
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
</script>
