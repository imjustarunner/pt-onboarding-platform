<template>
  <nav class="chart-switcher" :aria-label="label">
    <div class="chart-switcher-heading"><strong>{{ family ? 'Agency affiliations' : 'One client · agency charts' }}</strong><small>{{ family ? 'Choose the service you want to view.' : 'Each agency keeps its own chart and history for this person.' }}</small></div>
    <div class="chart-switcher-options">
      <button v-for="chart in charts" :key="`${chart.agencyId}:${chart.id}`" type="button"
        :aria-pressed="Number(chart.id) === Number(currentId)" @click="$emit('select', chart)">
        <ClientAgencyLogo :agency="{ ...chart, name: chart.agencyName, slug: chart.agencySlug }" />
        <span>{{ chart.agencyName }}<small>{{ Number(chart.id) === Number(currentId) ? 'Viewing' : 'Open' }}</small></span>
      </button>
    </div>
  </nav>
</template>
<script setup>
import ClientAgencyLogo from './ClientAgencyLogo.vue';
defineProps({ charts: { type: Array, default: () => [] }, currentId: [Number, String], family: Boolean, label: { type: String, default: 'Agency charts for this client' } });
defineEmits(['select']);
</script>
<style scoped>
.chart-switcher{padding:14px 24px;background:var(--bg-primary,#fff);border-bottom:1px solid var(--border-color,#dce6ed)}.chart-switcher-heading{display:grid;gap:4px;margin-bottom:10px}.chart-switcher small{font-size:.8rem;color:var(--text-secondary,#52677c)}.chart-switcher-options{display:flex;flex-wrap:wrap;gap:6px;padding:5px;border:1px solid var(--border-color,#d3dfeb);border-radius:14px;background:var(--bg-secondary,#f2f6fa);width:fit-content;max-width:100%}.chart-switcher button{display:flex;align-items:center;gap:10px;padding:10px 16px;border:1px solid transparent;border-radius:10px;background:transparent;color:var(--text-primary,#24405b);font:inherit;font-weight:600;text-align:left;cursor:pointer}.chart-switcher button[aria-pressed=true]{background:var(--bg-primary,#fff);border-color:#86a6c1;box-shadow:0 2px 5px #153b5b14}.chart-switcher button span{display:grid;gap:3px}.chart-switcher button :deep(img),.chart-switcher button :deep(.client-agency-initials){width:32px;height:32px;object-fit:contain;border-radius:5px}.chart-switcher button:focus-visible{outline:3px solid #2364ac;outline-offset:2px}@media(max-width:600px){.chart-switcher{padding:12px}.chart-switcher-options{width:auto}.chart-switcher button{flex:1;padding:9px}}
</style>
