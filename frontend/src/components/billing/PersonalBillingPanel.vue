<script setup>
import { ref } from 'vue';
import ResponsibleBillingParty from './ResponsibleBillingParty.vue';
import FamilyLedgerPanel from './FamilyLedgerPanel.vue';
import GuardianPaymentInsuranceTab from '../guardian/GuardianPaymentInsuranceTab.vue';

defineProps({
  agencyId: [Number, String],
  clientId: [Number, String],
  guardianUserId: [Number, String],
  serviceId: [Number, String],
  learningOnly: Boolean,
  readOnly: Boolean
});
const canManageBilling = ref(false);
</script>

<template>
  <ResponsibleBillingParty :agency-id="agencyId" :client-id="clientId" :read-only="readOnly"
    @loaded="canManageBilling = $event" />
  <template v-if="canManageBilling">
    <FamilyLedgerPanel :agency-id="agencyId" :client-id="clientId" :service-id="serviceId"
      :learning-only="learningOnly" :read-only="readOnly" hide-responsible-party />
    <GuardianPaymentInsuranceTab v-if="!readOnly" :agency-id="agencyId" :client-id="clientId"
      :guardian-user-id="guardianUserId" :learning-only="learningOnly" />
  </template>
</template>
