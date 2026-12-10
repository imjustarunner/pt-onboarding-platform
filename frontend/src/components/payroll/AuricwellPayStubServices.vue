<template>
  <section v-if="services?.length">
    <h3>Service pay sources</h3>
    <ul>
      <li v-for="(s, i) in services" :key="i">
        {{ s.serviceDate }} · {{ s.serviceCode }} · {{ s.units }}
        {{ ['H0031', 'H0032'].includes(s.serviceCode) ? 'minutes' : 'units' }} · {{ s.clinicalStatus }}
        {{ s.throughImport ? ' · Billing import' : ' · AuricWell'
        }}{{ s.automaticMatch ? ' · AuricWell draft skipped' : '' }}
      </li>
    </ul>
  </section>
</template>
<script setup>
defineProps({ services: Array });
</script>
