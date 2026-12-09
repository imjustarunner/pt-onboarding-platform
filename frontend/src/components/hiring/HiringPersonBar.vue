<template>
  <section class="person-bar" aria-label="Hiring record">
    <strong>{{ name }}</strong>
    <span>{{ company || ('Company #' + agencyId) }}<template v-if="job"> · {{ job }}</template></span>
    <p><strong>Current stage: {{ stage }}</strong><template v-if="view === 'onboarding' && ['Pre-Hire', 'Application'].includes(stage)"> · Preparing onboarding</template></p>
    <nav aria-label="This person’s hiring pages">
      <RouterLink v-for="link in links" :key="link.label" :to="link.to" :aria-current="view === link.key ? 'page' : undefined">{{ link.label }}</RouterLink>
    </nav>
  </section>
</template>
<script setup>
import { computed } from 'vue';
import { useRoute } from 'vue-router';
const props = defineProps({
  userId: [String, Number], agencyId: [String, Number], name: String,
  company: String, job: String, status: String, disposition: String, view: String
});
const route = useRoute();
const stage = computed(() => {
  if (props.disposition === 'not_hired') return 'Not hired';
  if (['PENDING_SETUP','PREHIRE_OPEN','PREHIRE_REVIEW'].includes(props.status)) return 'Pre-Hire';
  if (props.status === 'ONBOARDING') return 'Onboarding';
  if (['ACTIVE_EMPLOYEE','ACTIVE','COMPLETED'].includes(props.status)) return 'Active employee';
  return 'Application';
});
const links = computed(() => {
  const prefix = route.params?.organizationSlug ? '/' + route.params.organizationSlug : '';
  const context = { agencyId: String(props.agencyId) };
  for (const key of ['jobId','from','returnScope','returnStage','q','sort','attention','page','stage']) {
    if (route.query?.[key]) context[key] = route.query[key];
  }
  const location = (path, query = {}) => ({ path: prefix + path, query: { ...context, ...query } });
  const person = String(props.userId);
  const packages = '/admin/hiring/people/' + person + '/packages';
  const profile = '/admin/users/' + person;
  return [
    { key: 'application', label: 'Application', to: location('/admin/hiring/applicants', { candidateId: person }) },
    { key: 'pre_hire', label: 'Pre-Hire', to: stage.value === 'Application'
      ? location('/admin/hiring/start-pre-hire/' + person) : stage.value === 'Pre-Hire'
        ? location('/admin/pre-hire', { candidateId: person }) : location(packages, { phase: 'pre_hire' }) },
    { key: 'onboarding', label: 'Onboarding', to: location(packages, { phase: 'onboarding' }) },
    { key: 'documents', label: 'Documents', to: location(profile, { tab: 'documents' }) },
    { key: 'training', label: 'Training', to: location(profile, { tab: 'training' }) },
    { key: 'profile', label: 'Profile', to: location(profile) }
  ];
});
</script>
<style scoped>
.person-bar { display: flex; flex-wrap: wrap; align-items: baseline; gap: 8px 16px; padding: 14px 18px; margin: 12px 0; border: 1px solid #cadbd0; border-radius: 10px; color: #16382d; background: #f4f8f5; overflow-wrap: anywhere; }
.person-bar p { margin: 0; }
.person-bar nav { display: flex; flex-wrap: wrap; gap: 6px 14px; width: 100%; }
.person-bar a { padding: 4px 0; color: #18523f; }
.person-bar a[aria-current=page] { font-weight: bold; text-decoration-thickness: 2px; }
</style>
