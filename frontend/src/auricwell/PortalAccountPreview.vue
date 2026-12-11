<template>
  <section class="account-preview" :lang="locale" :aria-label="`Portal preview for ${account.name}`">
    <div class="preview-notice">
      <strong>Read-only portal preview</strong>
      <span>{{ account.name }} · {{ agency.name }}</span>
      <button v-if="showClose" type="button" @click="$emit('close')">Close preview</button>
    </div>
    <p v-if="error" class="preview-status" role="alert">{{ error }} <button type="button" @click="loadProfile">Try again</button></p>
    <p v-else-if="!profile" class="preview-status" role="status">Opening the client’s portal…</p>
    <FamilyPortalShell v-else family-navigation embedded :id-prefix="`preview-${agency.id}-${client.id}-${account.id}`" :learning="profile.branding.learning" :brand-name="brandName"
      :brand-subtitle="ft(isPersonal ? 'My account' : 'Family portal')"
      :logo-url="clinicalBrand ? AURICWELL_MARK_URL : profile.branding.logo" logo-is-symbol
      :agency-name="agency.name" :agency-logo="clinicalBrand ? profile.branding.logo : ''"
      :primary-color="clinicalBrand ? '#2467a7' : profile.branding.primaryColor"
      :user-name="account.name" :title="title" :navigation="navigation" :active="panel" support-key="help" @navigate="navigate">
      <template #header-tools>
        <button type="button" :lang="locale === 'es' ? 'en' : 'es'" @click="locale = locale === 'es' ? 'en' : 'es'">{{ locale === 'es' ? 'English' : 'Español' }}</button>
      </template>
      <template #context>
        <div class="working-profile">
          <div><small>{{ ft('Viewing') }}</small><strong>{{ profile.name }}{{ isPersonal ? ` (${ft('you')})` : '' }}</strong></div>
          <div v-if="profile.services?.length"><small>{{ ft('Service & team') }}</small>
            <strong v-for="service in profile.services" :key="service.id">{{ service.label }}<template v-if="service.providerName"> · {{ service.providerName }}</template></strong>
          </div>
        </div>
      </template>
      <template v-if="panel === 'family'">
        <FamilyDashboard :profiles="dashboardProfiles" :navigation="navigation" :appointments-visible="profile.appointments" read-only @navigate="navigate" @profile="(_, section) => navigate(section)" />
      </template>
      <template v-else-if="panel === 'overview'">
        <FamilyPortalHome :client-id="client.id" :agency-id="agency.id" :client-first-name="firstName" :show-plan="profile.plan"
          :documents-available="profile.documents" :learning="profile.branding.learning" read-only @navigate="navigate" />
      </template>
      <template v-else-if="panel === 'documents'">
        <button v-if="!profile.branding.learning" type="button" @click="navigate('family_billing')">Insurance cards · view receipt</button>
        <FamilyPendingDocuments :client-ids="[client.id]" read-only />
        <PortalSafetyPlans :client-id="client.id" compact read-only />
        <GuardianIntakeDocuments :client-id="client.id" :school="profile.clientType === 'school'" :learning="profile.branding.learning" />
        <GuardianSharedFiles :client-id="client.id" :learning="profile.branding.learning" />
        <PortalPaymentTasks v-if="!profile.limited" :agency-id="agency.id" :client-id="client.id" hide-empty signed read-only />
      </template>
      <GuardianAppointmentsPanel v-else-if="panel === 'appointments'" :client-id="Number(client.id)" :agency-id="agency.id"
        read-only family-notifications @help="navigate('help')" />
      <GuardianPlanProgressPanel v-else-if="panel === 'plan'" :client-id="client.id" :agency-id="agency.id" :client-type="profile.clientType" read-only />
      <GuardianProgressRecords v-else-if="['evaluations', 'checkins'].includes(panel)" :client-id="client.id" :client-name="firstName" :kind="panel" @help="navigate('help')" />
      <template v-else-if="panel === 'family_billing'"><InsuranceCardTasks v-if="!profile.branding.learning" :agency-id="agency.id" :client-id="client.id" read-only /><FamilyLedgerPanel :agency-id="agency.id" :client-id="client.id" read-only /></template>
      <GuardianContactCard v-else-if="['notifications','help'].includes(panel)" :agency-id="agency.id" :client-id="client.id"
        :text-controls="panel === 'notifications'" :preferences-only="panel === 'notifications'" hide-messages read-only />
      <p v-else-if="panel === 'family_messages'">Use the client chart’s Messages tab to review communications you have permission to see.</p>
      <p v-else-if="panel === 'account'">Use Access &amp; account above to manage this client’s portal account.</p>
      <p v-else-if="panel === 'records'">The client can submit a records request in their signed-in portal.</p>
    </FamilyPortalShell>
  </section>
</template>

<script setup>
import { computed, onBeforeUnmount, provide, ref } from 'vue';
import api from '../services/api';
import { portalReadApi } from './portalReadApi';
import { AURICWELL_MARK_URL } from '../constants/auricwellBrand';
import { familyLocaleKey, familyTranslator } from '../composables/useFamilyLocale';
import { normalizeTenantBrandKey } from '../utils/tenantBrandAssets';
import FamilyPortalShell from '../components/portal/FamilyPortalShell.vue';
import FamilyPortalHome from '../components/portal/FamilyPortalHome.vue';
import PortalPaymentTasks from '../components/portal/PortalPaymentTasks.vue';
import PortalSafetyPlans from '../components/safetyPlans/PortalSafetyPlans.vue';
import GuardianIntakeDocuments from '../components/guardian/GuardianIntakeDocuments.vue';
import GuardianSharedFiles from '../components/guardian/GuardianSharedFiles.vue';
import GuardianProgressRecords from '../components/guardian/GuardianProgressRecords.vue';
import GuardianAppointmentsPanel from '../components/guardian/GuardianAppointmentsPanel.vue';
import GuardianPlanProgressPanel from '../components/guardian/GuardianPlanProgressPanel.vue';
import GuardianContactCard from '../components/guardian/GuardianContactCard.vue';
import FamilyPendingDocuments from '../components/guardian/FamilyPendingDocuments.vue';
import FamilyDashboard from '../components/guardian/FamilyDashboard.vue';
import InsuranceCardTasks from '../components/billing/InsuranceCardTasks.vue';
import FamilyLedgerPanel from '../components/billing/FamilyLedgerPanel.vue';

const props = defineProps({account:Object, client:Object, agency:Object, showClose:{type:Boolean, default:true}});
defineEmits(['close']);
const readApi = portalReadApi(api,{clientId:props.client.id,agencyId:props.agency.id,userId:props.account.id});
provide('portalReadApi',readApi);
provide('clinicalFormsHttp',readApi);

const profile = ref(null), error = ref(''), panel = ref('family'), locale = ref('en');
const ft = familyTranslator(locale);
provide(familyLocaleKey, {locale, ft});
const firstName = computed(() => String(profile.value?.name || '').trim().split(/\s+/)[0]);
const isPersonal = computed(() => profile.value?.accountType === 'self');
const clinicalBrand = computed(() => profile.value?.branding.clinical && normalizeTenantBrandKey(profile.value.branding.slug) !== 'nlu');
const brandName = computed(() => clinicalBrand.value ? 'AuricWell' : profile.value?.branding.name || props.agency.name);
const dashboardProfiles = computed(() => [{
  client_id:props.client.id, agency_id:props.agency.id, agency_name:props.agency.name,
  full_name:profile.value?.name, client_type:profile.value?.clientType
}]);
const navigation = computed(() => {
  if (!profile.value) return [];
  const { appointments, plan, documents, billingOnly, limited, branding, careAllowed } = profile.value;
  const showCare = careAllowed ?? (!billingOnly && !limited);
  const accountGroup = ft(isPersonal.value ? 'My account' : 'Family & account');
  const careGroup = ft(isPersonal.value ? 'My care' : 'Client care');
  const navigation = [
    ['family', isPersonal.value ? 'My overview' : 'Family overview', 'dashboard', accountGroup],
    ['family_billing', branding.learning ? 'Balances & payments' : 'Billing & insurance', 'billing', accountGroup],
    ...(showCare ? [['family_messages', 'All secure messages', 'messages', accountGroup], ['notifications', 'Notification setup', 'tasks', accountGroup, true]] : []),
    ['account', 'Settings', 'account', accountGroup],
    ...(!billingOnly && !branding.learning ? [['records', 'Request my records', 'documents', accountGroup]] : []),
    ['help', 'Portal help & feedback', 'support', accountGroup],
    ...(showCare && appointments ? [['overview', 'Dashboard', 'dashboard', careGroup, true]] : []),
    ...(documents ? [['documents', 'Tasks & documents', 'tasks', careGroup]] : []),
    ...(plan ? [['plan', ft(branding.learning ? '{name}’s learning plan' : '{name}’s care plan', {name:firstName.value}), 'plan', careGroup]] : []),
    ...(appointments ? [['appointments', 'Appointments', 'sessions', careGroup]] : []),
    ...(showCare && !branding.learning ? [['checkins', 'Check-ins & trends', 'plan', careGroup, true], ['evaluations', 'Evaluations', 'documents', careGroup, true]] : [])
  ];
  return navigation.map(([key,label,icon,group,secondary]) => ({key,label:ft(label),icon,group,secondary}));
});
const title = computed(() => navigation.value.find(item => item.key === panel.value)?.label || ft('Your portal'));
function navigate(key) {
  if (key === 'billing') key = 'family_billing';
  if (key === 'messages') key = 'family_messages';
  if (navigation.value.some(item => item.key === key)) panel.value = key;
}
let sequence = 0;
async function loadProfile() {
  const request = ++sequence;
  error.value = '';
  try {
    const {data} = await readApi.get(`/guardian-portal/clients/${props.client.id}/preview-profile`, {skipGlobalLoading:true});
    if (request === sequence) {
      if (!profile.value && String(data.language || '').toLowerCase().startsWith('es')) locale.value = 'es';
      profile.value = data;
    }
  } catch (e) {
    if (request === sequence) error.value = e.response?.data?.error?.message || 'This portal view could not be opened.';
  }
}
void loadProfile();
onBeforeUnmount(() => { sequence++; });
</script>

<style scoped>
.account-preview{border:1px solid #b7cce1;border-radius:14px;overflow:clip;background:#f4f8fc}
.preview-notice{display:flex;align-items:center;flex-wrap:wrap;gap:12px;padding:12px 18px;background:#fff5da;color:#4a3b23}
.preview-notice span{flex:1}
.preview-notice button,.preview-status button{border:1px solid #b4bfce;border-radius:8px;background:white;color:#1d4772;padding:.5rem .75rem;font:inherit;cursor:pointer}
.preview-status{padding:16px}
.working-profile{display:flex;gap:16px 28px;flex-wrap:wrap;padding:10px 14px}
.working-profile div{display:grid;gap:4px}.working-profile small{color:#526c84}
.account-preview :deep(.family-portal){min-height:620px;background:#f6f8fc}
.account-preview :deep(.portal-sidebar),.account-preview :deep(.portal-sticky-header),.account-preview :deep(.family-bottom-nav){position:static}
.account-preview :deep(.portal-sidebar){align-self:start;height:auto;max-height:720px}
.account-preview :deep(.family-mobile){padding-bottom:0}
.account-preview :deep(.portal-main){scroll-margin-top:12px}
</style>
