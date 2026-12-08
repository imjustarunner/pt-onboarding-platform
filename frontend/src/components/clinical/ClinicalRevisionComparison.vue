<template>
  <details class="comparison" data-internal-review-only>
    <summary>Compare signed original and version {{ revision.revisionNumber }}</summary>
    <label v-if="parent && parent.id !== original.id">
      Compare against
      <select v-model="reference">
        <option value="original">Original signed version</option>
        <option value="parent">Previous linked version</option>
      </select>
    </label>
    <table>
      <caption>Saved note content and encounter details</caption>
      <thead><tr><th scope="col">Field</th><th scope="col">Version {{ before.revisionNumber }}</th><th scope="col">Version {{ revision.revisionNumber }}</th></tr></thead>
      <tbody><tr v-for="row in rows" :key="row.key">
        <th scope="row">{{ row.label }} <small v-if="row.previous !== row.current">Changed</small></th>
        <td>{{ row.previous ?? 'Not recorded' }}</td><td>{{ row.current ?? 'Not recorded' }}</td>
      </tr></tbody>
    </table>
  </details>
</template>

<script setup>
import { computed, ref } from 'vue';
import { revisionNarrativeFields } from '../../utils/clinicalNoteVersions.js';
const props = defineProps({ original: {type:Object, required:true}, revision: {type:Object, required:true}, parent: Object });
const reference = ref('original');
const before = computed(() => reference.value === 'parent' && props.parent ? props.parent : props.original);
function fields(revision) {
  const snapshot = revision.snapshot || {};
  const values = new Map();
  values.set('title', {label: 'Title', value: snapshot.title});
  for (const field of revisionNarrativeFields(snapshot.notePayload)) {
    values.set('narrative.' + field.key, {label: field.label, value: field.value});
  }
  for (const [key,label] of Object.entries({
    dateOfService:'Date of service', serviceCode:'Service code', durationMinutes:'Duration in minutes',
    startTime:'Start time', endTime:'End time', locationLabel:'Service location',
    participants:'Participants', patientPresent:'Patient present', sourceTimezone:'Time zone'
  })) {
    const value = snapshot.encounterContext?.[key];
    if (value != null && value !== '') values.set('encounter.' + key, {label, value});
  }
  return values;
}
const rows = computed(() => {
  const prior = fields(before.value), current = fields(props.revision);
  return [...new Set([...prior.keys(), ...current.keys()])].map(key => ({
    key, label: (prior.get(key) || current.get(key)).label, previous: prior.get(key)?.value, current: current.get(key)?.value
  }));
});
</script>

<style scoped>
.comparison { margin:.6rem 0; overflow:auto }
summary { cursor:pointer; font-weight:600 }
table { width:100%; table-layout:fixed; border-collapse:collapse; margin-top:.5rem }
th,td { text-align:left; vertical-align:top; padding:.35rem; border-bottom:1px solid #cad6dd; white-space:pre-wrap; overflow-wrap:anywhere }
th:first-child { width:22% }
small { display:block; font-weight:normal }
caption { text-align:left; padding:.35rem }
</style>
