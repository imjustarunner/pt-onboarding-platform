<template>
  <BrandingProvider>
    <div class="portal-account-shell">
      <AccountSecurityNotice v-if="authStore.isAuthenticated" class="security-fallback" />
      <slot />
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
import { computed, onMounted, onUnmounted, watch } from 'vue';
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
import { startActivityTracking, stopActivityTracking } from '../../utils/activityTracker';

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

const onSessionUnlock = () => {
  sessionLockStore.unlock();
};

const onSessionLockLogout = async () => {
  await authStore.logout('session_lock_logout', { skipStatusPrompt: true });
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
