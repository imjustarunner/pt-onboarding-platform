<template>
  <PlotlineSessionBoundary v-if="plotlinePrivateSession && route.name !== 'EmploymentNotice'" />
  <router-view v-if="route.name === 'EmploymentNotice'" />
  <router-view v-else-if="route.meta?.plotlineSupport" />
  <router-view v-else-if="route.meta?.tutoringGuest" />
  <TutoringHubBoundary v-else-if="sessionHubSurface"><router-view /></TutoringHubBoundary>
  <router-view v-else-if="route.meta?.guestPaymentSurface" :key="route.fullPath" />
  <AssistantAppShell v-else-if="assistantSurface"><router-view /></AssistantAppShell>
  <PublicWebsiteShell v-else-if="route.meta?.publicMarketingHub"><router-view /></PublicWebsiteShell>
  <router-view v-else-if="route.meta?.plotlineEntry" />
  <router-view v-else-if="publicEnrollmentSurface" />
  <router-view v-else-if="publicLoginSurface" />
  <router-view v-else-if="plotlineInterview" />
  <PlotlineCompanyView v-else-if="plotlineCompany && route.meta.companyDashboard" :agency-id="Number(plotlineCompany.id)" />
  <PlotlineWorkspaceShell v-else-if="plotlineCompany" :agency="plotlineCompany">
    <p v-if="route.meta.conversaWorkspace" role="status">Conversa is not enabled for this company.</p>
    <router-view v-else />
  </PlotlineWorkspaceShell>
  <main v-else-if="auth.isAuthenticated && companyScope.locked.value" role="status">Opening company…</main>
  <main v-else-if="route.matched?.length === 0 || enteringStandaloneCompany" role="status">Opening workspace…</main>
  <PortalAccountShell v-else-if="portalAccountSurface"><router-view /></PortalAccountShell>
  <AppWorkspace v-else />
</template>

<script setup>
import { computed, defineAsyncComponent, h } from 'vue';
import { useRoute } from 'vue-router';
import { useAuthStore } from './store/auth';
import { useAgencyStore } from './store/agency';
import { isStandalonePlotline } from './utils/workingOrganization.js';
import { usePlotlineCompanyScope } from './composables/usePlotlineCompanyScope';

// Lazy-load surface shells so non-matching workspaces (e.g. family portal vs
// PlotLine vs tutoring vs public websites) never pay upfront parse/download cost.
const TutoringHubBoundary = defineAsyncComponent(() => import('./components/tutoring/TutoringHubBoundary.vue'));
const PlotlineWorkspaceShell = defineAsyncComponent(() => import('./components/plotline/PlotlineWorkspaceShell.vue'));
const PlotlineSessionBoundary = defineAsyncComponent(() => import('./components/plotline/PlotlineSessionBoundary.vue'));
const AssistantAppShell = defineAsyncComponent(() => import('./components/assistants/AssistantAppShell.vue'));
const PublicWebsiteShell = defineAsyncComponent(() => import('./components/public/PublicWebsiteShell.vue'));

// The ordinary workspace owns employee widgets and polling. Never mount it for
// an assistant, including during a direct navigation to a forbidden staff URL.
const PlotlineCompanyView = defineAsyncComponent(() => import('./views/PlotlineCompanyView.vue'));
const PortalAccountShell = defineAsyncComponent(() => import('./components/portal/PortalAccountShell.vue'));
const AppWorkspace = defineAsyncComponent({
  loader: () => import('./AppWorkspace.vue'),
  delay: 0,
  loadingComponent: { render: () => h('main', {
    role: 'status', style: 'padding:32px;font:16px/1.5 system-ui,sans-serif;min-height:100vh;box-sizing:border-box'
  }, 'Opening your workspace…') }
});
const route = useRoute();
const publicEnrollmentSurface=computed(()=>route.meta?.requiresAuth!==true && new Set([
 'PublicIntakeSigning','PublicIntakeSigningShort','AdaptiveJoinHub','AdaptiveJoinService',
 'OrganizationAdaptiveJoinAlt','OrganizationAdaptiveJoinService','CoGuardianInvite','OrganizationCoGuardianInvite'
]).has(String(route.name || '')));
const auth = useAuthStore();
const agencies=useAgencyStore();
const companyScope=usePlotlineCompanyScope(route,agencies);
// A picker updates the store before the router commits. Avoid mounting or
// refreshing clinical widgets for a standalone company during that interval.
const enteringStandaloneCompany = computed(() => auth.isAuthenticated && !!agencies.routeOrganization
  && isStandalonePlotline(agencies.routeOrganization)
  && Number(agencies.routeOrganization.id) === Number(agencies.currentAgency?.id)
  && !!route.params?.organizationSlug && !companyScope.locked.value);
const plotlineInterview=computed(()=>route.name==='BrandedInterview' && companyScope.locked.value);
const plotlineCompany = computed(() => auth.isAuthenticated && companyScope.locked.value ? companyScope.company.value : null);
const sessionHubSurface=computed(()=>{
 if(!route.meta?.sessionHub)return false;
 let flags=agencies.currentAgency?.feature_flags||{};try{if(typeof flags==='string')flags=JSON.parse(flags);}catch{return false;}
 return flags.tutoringSessionHubV2===true;
});
const assistantSurface = computed(() => String(auth.user?.role || '').toLowerCase() === 'assistant' || route.meta?.assistantSurface === true);
// Guardian / dependent / school-staff accounts never use the staff global navigation bar or employee widgets.
// Mounting PortalAccountShell avoids downloading AppWorkspace and firing staff-only background polls while
// preserving BrandingProvider, AccountSecurityNotice, SessionLockScreen, and inactivity tracking.
const portalAccountRoles = new Set(['client_guardian', 'guardian', 'client', 'school_staff']);
const portalAccountSurface = computed(() => (
  auth.isAuthenticated
  && !assistantSurface.value
  && !route.meta?.familyCommandCenter
  && portalAccountRoles.has(String(auth.user?.role || '').toLowerCase())
));
// Sign-in must remain available when an unrelated employee widget cannot load.
// Login views own their branding; authentication and route guards stay in place.
const publicLoginNames = new Set(['Login', 'OrganizationLogin', 'ParentOrganizationLogin']);
const schoolPortalEntryNames = new Set(['SchoolCareBridgeLogin', 'SchoolCareBridgeSchool']);
const publicEnrollmentNames = new Set(['PublicIntakeSigning', 'PublicIntakeSigningShort']);
const publicRecoveryNames = new Set(['SessionEnded', 'OrganizationSessionEnded']);
// Authentication succeeds before LoginView finishes preparing the destination.
// Keep that same form mounted until navigation, including its retry/error state.
const publicLoginSurface = computed(() => publicEnrollmentNames.has(route.name) || publicRecoveryNames.has(route.name) || publicLoginNames.has(route.name)
  || (!auth.isAuthenticated && schoolPortalEntryNames.has(route.name)));
const plotlinePrivateSession=computed(()=>!route.meta?.plotlineSupport && auth.isAuthenticated && !assistantSurface.value && !publicLoginSurface.value
  && !['client','guardian','client_guardian'].includes(String(auth.user?.role || '').toLowerCase())
  && (route.meta?.plotlineEntry===true || !!plotlineCompany.value || plotlineInterview.value || companyScope.locked.value));
</script>
