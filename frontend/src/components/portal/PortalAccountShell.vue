<template>
  <BrandingProvider>
    <div class="portal-account-shell">
      <AccountSecurityNotice v-if="authStore.isAuthenticated" class="security-fallback" />
      <!-- Mirror AppWorkspace: content behind a lock or inactivity warning must not keep keyboard focus or accept input. -->
      <div
        class="portal-account-content"
        :inert="contentLocked || null"
        :aria-hidden="contentLocked ? 'true' : undefined"
      >
        <slot />
      </div>
      <SessionLockScreen
        v-if="authStore.isAuthenticated"
        :is-locked="sessionLockStore.isLocked"
        @unlock="onSessionUnlock"
        @logout="onSessionLockLogout"
      />
      <InactivityWarningModal
        v-if="authStore.isAuthenticated || sessionLockStore.warningActive"
        :suppress-actions="sessionLockStore.isLocked"
      />
      <PoweredByFooter v-if="showFooter" />
    </div>
  </BrandingProvider>
</template>

<script setup>
import { computed, provide, onMounted, onUnmounted, unref, watch } from 'vue';
import { useRoute } from 'vue-router';
import BrandingProvider from '../BrandingProvider.vue';
import AccountSecurityNotice from '../AccountSecurityNotice.vue';
import SessionLockScreen from '../SessionLockScreen.vue';
import InactivityWarningModal from '../InactivityWarningModal.vue';
import PoweredByFooter from '../PoweredByFooter.vue';
import { useAuthStore } from '../../store/auth';
import { useAgencyStore } from '../../store/agency';
import { useBrandingStore } from '../../store/branding';
import { useOrganizationStore } from '../../store/organization';
import { useSessionLockStore } from '../../store/sessionLock';
import {
  resetActivityTimer,
  startActivityTracking,
  stopActivityTracking
} from '../../utils/activityTracker';

const route = useRoute();
const authStore = useAuthStore();
const agencyStore = useAgencyStore();
const brandingStore = useBrandingStore();
const organizationStore = useOrganizationStore();
const sessionLockStore = useSessionLockStore();

const showFooter = computed(() => (
  authStore.isAuthenticated
  && !['GuardianPortal', 'OrganizationGuardianPortal'].includes(String(route.name || ''))
  && !route.meta?.fundthred
));

const contentLocked = computed(() => !!(sessionLockStore.isLocked || sessionLockStore.warningActive));

provide('familyPortalContentLocked', contentLocked);
const onSessionUnlock = () => {
  sessionLockStore.unlock();
  sessionLockStore.dismissWarning();
  resetActivityTimer();
};

// Same session-ended path as the staff workspace so portal users return to their tenant login.
const onSessionLockLogout = async () => {
  stopActivityTracking({ dismissWarning: false });
  const { getLoginUrlForRedirect, getCurrentPortalSlugFromHostCache, getCurrentPortalSlugFromPath } =
    await import('../../utils/loginRedirect');
  const {
    resolveSessionTimeoutTenantKey,
    rememberSessionEndedContext,
    markSessionEndedRedirecting
  } = await import('../../utils/sessionTimeoutBranding');
  markSessionEndedRedirecting();
  const loginUrl = getLoginUrlForRedirect(unref(authStore.user), null, { timeout: true });
  const agency = agencyStore.currentAgency || {};
  const tenantKey = resolveSessionTimeoutTenantKey({
    slug: agency.slug || agency.portal_url || agency.portalUrl,
    portalUrl: agency.portal_url || agency.portalUrl,
    agencyName: agency.name,
    hostSlug: getCurrentPortalSlugFromHostCache() || getCurrentPortalSlugFromPath() || ''
  });
  rememberSessionEndedContext({ loginUrl, tenantKey });
  await authStore.logout('timeout', {
    redirectTo: `/session-ended?tenant=${encodeURIComponent(tenantKey)}&login=${encodeURIComponent(loginUrl)}`
  });
};

const syncRouteOrganization = () => {
  const slug = typeof route.params?.organizationSlug === 'string'
    ? String(route.params.organizationSlug).trim()
    : '';
  if (!slug) return;
  void Promise.allSettled([
    organizationStore.fetchBySlug(slug),
    brandingStore.fetchAgencyTheme(slug)
  ]);
};

watch(() => route.params?.organizationSlug, (next, prev) => {
  if (next && next !== prev) syncRouteOrganization();
});

onMounted(() => {
  if (authStore.isAuthenticated && !route.meta?.familyCommandCenter) {
    void startActivityTracking();
  }
  syncRouteOrganization();
  if (authStore.isAuthenticated && (!Array.isArray(agencyStore.userAgencies) || agencyStore.userAgencies.length === 0)) {
    void agencyStore.fetchUserAgencies().catch(() => {});
  }
});

onUnmounted(() => {
  stopActivityTracking();
});
</script>

<style scoped>
.portal-account-shell {
  min-height: 100vh;
}
.security-fallback {
  position: fixed;
  top: 8px;
  right: 12px;
  z-index: 950;
}
</style>
