<template>
  <section class="payment-agencies">
    <p>{{ ft('Your cards are private to your account. Each organization manages its own payments.') }}</p>
    <button v-if="billingProfile" type="button" @click="$emit('clear-profile')">{{ ft('View all family billing') }}</button>
    <article v-for="agency in visibleAgencies" :key="agency.id">
      <h2>{{ agency.name }}</h2>
      <details :open="visibleAgencies.length === 1 || targetsCard(agency.id) || undefined">
        <summary>{{ ft(agencyLearning(agency.id) ? 'Payment methods' : 'Insurance & payments') }}</summary>
        <GuardianPaymentInsuranceTab :agency-id="agency.id" :guardian-user-id="guardianUserId"
          :client-id="billingProfile?.clientId" :learning-only="agencyLearning(agency.id)" :start-with-card="targetsCard(agency.id)" />
      </details>
      <details>
        <summary>{{ ft('Balances, payments & receipts') }}</summary>
        <FamilyLedgerPanel :agency-id="agency.id" :client-id="billingProfile?.clientId" :learning-only="agencyLearning(agency.id)" />
      </details>
    </article>
  </section>
</template>
<script setup>
import { computed, provide } from 'vue';
import { useFamilyLocale } from '../../composables/useFamilyLocale';
import FamilyLedgerPanel from '../billing/FamilyLedgerPanel.vue';
import GuardianPaymentInsuranceTab from './GuardianPaymentInsuranceTab.vue';
import { familyProfilesLearningOnly } from '../../utils/familyPortalContext.js';

// The family wallet belongs to the guardian at the chosen organization.
provide('portalCareContext', null);
const { ft } = useFamilyLocale();
const props = defineProps({
  profiles: { type: Array, default: () => [] },
  agencies: { type: Array, default: () => [] },
  guardianUserId: [Number, String],
  cardAgencyId: [Number,String],
  billingProfile: Object
});
defineEmits(['clear-profile']);
const visibleAgencies = computed(() => props.billingProfile
  ? props.agencies.filter(agency => Number(agency.id) === Number(props.billingProfile.agencyId))
  : props.agencies);
function targetsCard(agencyId) {
  return !!props.cardAgencyId && Number(agencyId) === Number(props.cardAgencyId);
}
function agencyLearning(id) {
  const profiles = props.profiles.flatMap(profile => {
    const contexts = profile.care_contexts?.length ? profile.care_contexts : [profile];
    return contexts.filter(context => Number(context.agency_id) === Number(id))
      .map(context => ({...profile, ...context, care_contexts: [context]}));
  });
  return familyProfilesLearningOnly(profiles);
}
</script>
<style scoped>
.payment-agencies{display:grid;gap:12px}.payment-agencies>p{margin:0;color:#486079}
article{border-block-start:1px solid #cdd9e4;padding:12px 0}h2{font-size:19px;color:#173451;margin:0}
summary{min-height:44px;padding:9px 0;font-weight:600;color:#16457c;cursor:pointer}
select{display:block;max-width:100%;min-height:44px}details+details{border-block-start:1px solid #e0e8ef}
</style>
