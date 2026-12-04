<template>
  <OrganizationLearningScope as="main" class="training-import-workspace">
    <header>
      <h1>PlotLine Learning administration</h1>
      <p>Upload a training ZIP or choose an organization to import an individual JSON or reopen a saved edition.</p>
    </header>
    <p v-if="loading" role="status">Loading organizations…</p>
    <p v-else-if="error" class="pl-alert" role="alert">
      {{ error }} <button type="button" @click="loadCompanies">Retry</button>
    </p>
    <template v-else>
      <label for="training-import-organization">Organization for individual JSON and saved editions</label>
      <select id="training-import-organization" v-model="agencyId">
        <option :value="null">Choose an organization</option>
        <option v-for="company in companies" :key="company.id" :value="company.id">{{ company.name }} ({{ company.slug }})</option>
      </select>
      <TrainingPackageImporter :agency-id="agencyId" :agency-palette="agencyPalette" />
    </template>
  </OrganizationLearningScope>
</template>

<script setup>
import { computed, onMounted, ref } from 'vue';
import api from '../../services/api';
import { resolveTenantPalette } from '../../utils/tenantPalette';
import TrainingPackageImporter from '../../components/admin/TrainingPackageImporter.vue';
import OrganizationLearningScope from '../../components/training/OrganizationLearningScope.vue';

const loading = ref(true);
const error = ref('');
const agencyId = ref(null);
const companies = ref([]);
const agencyPalette = computed(() => {
  const company = companies.value.find(row => row.id === agencyId.value);
  return company ? resolveTenantPalette(company.slug, company.palette) : null;
});

async function loadCompanies() {
  loading.value = true;
  error.value = '';
  try {
    const { data } = await api.get('/provider-update/document-learning/packages/companies');
    companies.value = data.companies;
    if (companies.value.length === 1) agencyId.value = companies.value[0].id;
  } catch (err) {
    error.value = err.response?.data?.error?.message || 'Could not load training organizations.';
  } finally { loading.value = false; }
}
onMounted(loadCompanies);
</script>

<style scoped>
.training-import-workspace { padding: clamp(14px, 3vw, 36px); background: var(--pl-paper); min-height: 100vh; }
.training-import-workspace > header { margin-bottom: 20px; }
.training-import-workspace > label { display: block; }
.training-import-workspace > select { min-height: 44px; max-width: 100%; margin-block: 8px; }
</style>
