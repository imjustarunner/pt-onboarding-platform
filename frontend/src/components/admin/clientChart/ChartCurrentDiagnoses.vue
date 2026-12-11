<template>
  <section aria-label="Current diagnoses">
    <strong>Current diagnoses</strong>
    <p v-if="loading" role="status">Loading diagnoses…</p>
    <p v-else-if="unavailable">Current diagnoses unavailable.</p>
    <ul v-else-if="diagnoses.length">
      <li v-for="(dx, index) in diagnoses" :key="dx.id || dx.icd10_code || dx.code">
        {{ dx.icd10_code || dx.code }} {{ dx.description }}{{ index === 0 ? ' · Primary' : '' }}
      </li>
    </ul>
    <p v-else>No current diagnoses on file.</p>
  </section>
</template>

<script setup>
defineProps({ diagnoses: { type: Array, required: true }, loading: Boolean, unavailable: Boolean });
</script>
