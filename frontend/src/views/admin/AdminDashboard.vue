<template>
  <div>
    <!-- Classic dashboards (default experience) -->
    <div v-if="!user">
      <div class="container">
        <div class="loading">Loading...</div>
      </div>
    </div>

    <div v-else-if="!hasTenantContext && !isPlatformHost && !explicitPlatformDashboard" class="container" role="status">
      Loading workspace...
    </div>

    <!-- Platform superadmin HQ only when not inside a tenant URL / selected tenant -->
    <SuperadminPlatformDashboard
      v-else-if="isSuperAdmin && !hasTenantContext && !isSuperadminPreview && !useClassicPlatform"
    />
    <div v-else-if="isSuperAdmin && !hasTenantContext && !isSuperadminPreview && useClassicPlatform">
      <div class="beta-banner">
        <span class="beta-banner-text">Classic platform dashboard</span>
        <button class="beta-banner-try" @click="goModernPlatform">Use Plot Twist HQ dashboard →</button>
      </div>
      <SuperAdminDashboard />
    </div>

    <!-- SuperAdmin inside a tenant → tenant management dashboard (classic via ?classic=1) -->
    <AgencyAdminDashboard
      v-else-if="isSuperAdmin && hasTenantContext && !isSuperadminPreview && useClassicTenant"
    />
    <TenantAdminDashboard
      v-else-if="isSuperAdmin && hasTenantContext && !isSuperadminPreview"
    />
    <AgencyAdminDashboard
      v-else-if="isSuperadminPreview"
      :preview-mode="true"
    />
    <AgencyAdminDashboard
      v-else-if="isTenantAdminRole && useClassicTenant"
    />
    <TenantAdminDashboard
      v-else-if="isTenantAdminRole"
    />
    <div v-else class="container">
      <div class="error">Access denied. This dashboard is only available to administrators, supervisors, and clinical practice assistants.</div>
    </div>
  </div>
</template>

<script setup>
import { computed, onMounted } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { useAuthStore } from '../../store/auth';
import { useAgencyStore } from '../../store/agency';
import { useBrandingStore } from '../../store/branding';
import { isPlatformWorkspaceHost, isLocalWorkspaceHost } from '../../utils/workspaceDestination';
import { isAuricwellHost } from '../../auricwell/paths';
import { useSuperadminPlatformPreview } from '../../composables/useSuperadminPlatformPreview';
import { isSupervisor } from '../../utils/helpers.js';
import { setRememberedGoogleLogin } from '../../utils/loginRemember';
import api from '../../services/api';
import SuperAdminDashboard from './SuperAdminDashboard.vue';
import SuperadminPlatformDashboard from './SuperadminPlatformDashboard.vue';
import AgencyAdminDashboard from './AgencyAdminDashboard.vue';
import TenantAdminDashboard from './TenantAdminDashboard.vue';

const authStore = useAuthStore();
const agencyStore = useAgencyStore();
const brandingStore = useBrandingStore();
const route = useRoute();
const router = useRouter();
const explicitPlatformDashboard = computed(() => route.name === 'PlatformSuperadminDashboard');
// AuricWell is a shared app origin: /admin is the platform entry, while
// /:organizationSlug/admin remains the selected tenant's administration.
const isPlatformHost = isPlatformWorkspaceHost(window.location.hostname) || isLocalWorkspaceHost(window.location.hostname) || isAuricwellHost(window.location.hostname);
const user = computed(() => authStore.user);
const { isSuperadminPreview } = useSuperadminPlatformPreview({ route, authStore, agencyStore });

const isSuperAdmin = computed(() => {
  const role = String(user.value?.role || '').toLowerCase();
  return role === 'super_admin' || role === 'superadmin';
});

/** Workspace identity comes from the address, not a persisted tenant selection. */
const hasTenantContext = computed(() => {
  if (explicitPlatformDashboard.value) return false;
  const slug = route.params?.organizationSlug;
  if (typeof slug === 'string' && slug.trim()) return true;
  return !!brandingStore.portalHostPortalUrl;
});

const useClassicPlatform = computed(() => String(route.query.classic || '') === '1');
const useClassicTenant = computed(() => String(route.query.classic || '') === '1');

const isTenantAdminRole = computed(() => {
  const role = String(user.value?.role || '').toLowerCase();
  return (
    role === 'admin'
    || role === 'support'
    || role === 'club_manager'
    || role === 'provider_plus'
    || role === 'clinical_practice_assistant'
    || isSupervisor(user.value)
  );
});

onMounted(() => {
  // Remember SSO without changing the workspace chosen by the URL.
  if (isSuperAdmin.value && String(route.query?.sso || '') === '1') {
    const ssoOrg = String(route.query?.ssoOrg || '').trim().toLowerCase();
    const username = String(authStore.user?.username || authStore.user?.email || '').trim();
    if (ssoOrg && username) {
      setRememberedGoogleLogin({ username, orgSlug: ssoOrg, displayName: [authStore.user?.firstName || authStore.user?.first_name, authStore.user?.lastName || authStore.user?.last_name].filter(Boolean).join(' '), loginHint: authStore.user?.email || username });
    }
    const nextQuery = { ...route.query };
    delete nextQuery.sso;
    delete nextQuery.ssoOrg;
    router.replace({ path: route.path, query: nextQuery, hash: route.hash }).catch(() => {});
  }

  const role = String(user.value?.role || '').toLowerCase();
  const dashboardType = role === 'super_admin' || role === 'superadmin' ? 'super_admin' : 'agency';
  const agencyId = agencyStore.currentAgency?.value?.id ?? agencyStore.currentAgency?.id ?? null;
  api.post('/auth/activity-log', {
    actionType: 'admin_dashboard_view',
    metadata: { dashboardType, path: '/admin', agencyId }
  }, { skipGlobalLoading: true }).catch(() => {});
});

const goModernPlatform = () => {
  router.push(explicitPlatformDashboard.value ? '/platform-dashboard' : '/admin');
};
</script>

<style scoped>
.beta-banner {
  display: flex;
  align-items: center;
  gap: 12px;
  background: linear-gradient(90deg, #0f172a 0%, #1e3a5f 100%);
  color: white;
  padding: 10px 20px;
  font-size: 14px;
  position: sticky;
  top: 0;
  z-index: 200;
}

.beta-banner-text {
  flex: 1;
  font-weight: 500;
}

.beta-banner-try {
  background: #7c3aed;
  color: white;
  border: none;
  border-radius: 6px;
  padding: 6px 16px;
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;
  white-space: nowrap;
}
</style>
