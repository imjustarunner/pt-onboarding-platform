<template>
  <ClientChartShell :tabs="[{id:'records',label:'Medical Record'}]" :subnav="[{id:'diagnoses',label:'Diagnoses'}]" active-tab="records" active-sub="diagnoses" :header-collapsed="collapsed">
    <template #header><header class="fixture-header"><strong>Taylor Example · synthetic chart</strong><button @click="collapsed=!collapsed">Toggle header</button></header></template>
    <template #quick-actions><div class="profile-quick-actions"><button @click="screen='chart'">Diagnoses on file</button><button @click="screen='plan'">Review treatment plan</button></div></template>
    <TreatmentPlanApprovalPanel v-if="screen==='plan'" :agency-id="7" :client-id="10" :plan-id="42" />
    <ClinicalDiagnosisSetHistory v-else :agency-id="7" :client-id="10" />
  </ClientChartShell>
</template>
<script setup>
import {ref} from 'vue';
import ClinicalDiagnosisSetHistory from '../../src/components/clinical/ClinicalDiagnosisSetHistory.vue';
import TreatmentPlanApprovalPanel from '../../src/components/clinical/TreatmentPlanApprovalPanel.vue';
import ClientChartShell from '../../src/components/admin/clientChart/ClientChartShell.vue';
const screen=ref('chart'),collapsed=ref(false);
</script>
<style>body{margin:0;color:#183546;font:16px system-ui;background:#f1f5f8}button{cursor:pointer}.fixture-header,.profile-quick-actions{padding:12px;display:flex;justify-content:space-between;gap:10px}.tab-content{padding:16px}.fixture-header{background:#e8eff4}.clinical-context textarea{min-height:50px}</style>
