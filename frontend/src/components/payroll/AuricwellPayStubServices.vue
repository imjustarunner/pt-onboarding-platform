<template>
  <section v-if="services?.length">
    <h3>Service pay sources</h3>
    <ul>
      <li v-for="(s, i) in services" :key="i">
        {{ s.serviceDate }} · {{ s.serviceCode }} · {{ s.clinicalStatus }} ·
        <template v-if="s.unpaid">Unpaid</template>
        <template v-else
          >{{ s.units }} {{ ['H0031', 'H0032'].includes(s.serviceCode) ? 'minutes' : 'units' }}</template
        >
        {{ s.throughImport ? ' · Billing import' : ' · AuricWell'
        }}{{ s.automaticMatch ? ' · Already included in import' : '' }}
      </li>
    </ul>
  </section>
</template>
<script setup>
defineProps({ services: Array });
</script>
