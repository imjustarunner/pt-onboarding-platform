import { conversaEventBrowserBranding } from './constants/conversa.js';
import { vAddressAutocomplete } from './directives/addressAutocomplete.js';
import './styles/addressAutocomplete.css';
import { schoolCareBridgeBrowserBrand } from './composables/useSchoolCareBridgeBranding';
import { fundthredBrowserBrand } from './composables/useFundThredBranding';
import { PLATFORM_BRAND } from './config/platformBrand.js';
import { publicBrowserBranding } from './utils/publicBrowserBranding.js';
import { createApp, watchEffect } from 'vue';
import { createPinia } from 'pinia';
import { isNavigationFailure, NavigationFailureType } from 'vue-router';
import App from './App.vue';
import router from './router';
import './style.css';
import './styles/data-surfaces.css';
import './styles/application-appearance.css';
import './styles/conversa.css';

import { useAgencyStore } from './store/agency';
import { useAuthStore } from './store/auth';
import { useBrandingStore } from './store/branding';
import { applyStoredDarkMode } from './utils/darkMode';
import { isStandalonePwa } from './utils/pwa';
import { tenantFaviconUrl } from './utils/tenantBrandAssets';
import { i18n } from './i18n';
import { startStartupBranding } from './utils/startupBranding.js';
import { createChunkLoadRecovery, installChunkLoadRecovery } from './utils/chunkLoadRecovery.js';
import api from './services/api.js';
import { verifyStartupSession } from './utils/startupSession.js';
import { isDemoWindowSession } from './utils/demoWindowSession.js';
import { prepareMobileMainHandoff, completeMobileMainHandoff } from './utils/mobileMainHandoff.js';

/** Bump when shell assets change materially (forces one reload so users pick up new schedule UI). */
const APP_SHELL_VERSION = '2026-09-25-plot-twist-brand-settings';
let pendingChunkReloadPath = null;
let routerHooksInstalled = false;
const chunkRecovery = createChunkLoadRecovery({ buildId: import.meta.env.VITE_APP_BUILD_ID });
installChunkLoadRecovery({ recovery: chunkRecovery, destination: () => pendingChunkReloadPath });

function installRouterHooks() {
  if (routerHooksInstalled) return;
  routerHooksInstalled = true;
  // Register before app.use(router), which starts the initial lazy route import.
  router.beforeEach((to) => { pendingChunkReloadPath = to.fullPath; });
  router.afterEach((_to, _from, failure) => { if (!failure) pendingChunkReloadPath = null; });
  router.onError((error, to) => { chunkRecovery.recover(error, to?.fullPath || pendingChunkReloadPath); });
}

export async function bootstrapFullApp() {
  if (window.__PT_EARLY_REDIRECT__) return;
  installRouterHooks();

  const isEmploymentNotice = window.location.pathname === '/employment-notice';
  const priorShell = localStorage.getItem('appShellVersion');
  if (!priorShell) {
    // First-time / cold browser visit: record shell version without forcing a full double page reload.
    localStorage.setItem('appShellVersion', APP_SHELL_VERSION);
  } else if (priorShell !== APP_SHELL_VERSION) {
    localStorage.setItem('appShellVersion', APP_SHELL_VERSION);
    if (sessionStorage.getItem('appShellReload') !== APP_SHELL_VERSION) {
      sessionStorage.setItem('appShellReload', APP_SHELL_VERSION);
      window.location.reload();
      return;
    }
  }

  const mobileMainHandoff = prepareMobileMainHandoff();
  if (isStandalonePwa()) {
    document.documentElement.classList.add('is-standalone-pwa');
    document.documentElement.setAttribute('data-display-mode', 'standalone');
  } else {
    document.documentElement.setAttribute('data-display-mode', 'browser');
  }

  const app = createApp(App);
  app.directive('address-autocomplete', vAddressAutocomplete);
  const pinia = createPinia();

  app.use(pinia);
  const authStore = useAuthStore(pinia);
  if (isEmploymentNotice) {
    app.use(router);
    app.use(i18n);
    document.title = 'Important Employment Notice';
    app.mount('#app');
    return;
  }

  // Consume any fresh identity already verified by the lightweight auth entry
  // or guardian gate to avoid a redundant /api/users/me round-trip.
  const preverified = window.__PT_PREVERIFIED_USER__;
  if (preverified) {
    delete window.__PT_PREVERIFIED_USER__;
  }
  const hasFreshPreverified = Boolean(
    preverified &&
    preverified.user &&
    preverified.user.id &&
    (Date.now() - Number(preverified.verifiedAt || 0)) < 30000
  );

  if (mobileMainHandoff) {
    try {
      await completeMobileMainHandoff({
        api, authStore, agencyStore: useAgencyStore(pinia), handoff: mobileMainHandoff,
        startActivityTracking: async options => (await import('./utils/activityTracker.js')).startActivityTracking(options)
      });
    } catch {
      authStore.clearAuth();
    }
  } else if (hasFreshPreverified && !isDemoWindowSession()) {
    if (!authStore.isAuthenticated || Number(authStore.user?.id) !== Number(preverified.user.id)) {
      authStore.setAuth(localStorage.getItem('authToken') || null, preverified.user);
    }
    if (typeof authStore.markStartupVerified === 'function') {
      authStore.markStartupVerified(preverified.user);
    }
  } else {
    await verifyStartupSession({
      api, authStore,
      route: router.resolve(window.location.pathname + window.location.search + window.location.hash),
      demo: isDemoWindowSession()
    });
  }

  app.use(router);
  app.use(i18n);

  // Preload branding before first paint to prevent "wrong theme/logo flash"
  const brandingStore = useBrandingStore(pinia);
  const agencyStore = useAgencyStore(pinia);

  startStartupBranding(brandingStore, agencyStore, window.location.pathname);

  const conversaBrowserBrand = () => conversaEventBrowserBranding(
    router.currentRoute.value?.matched?.length ? router.currentRoute.value.path : window.location.pathname
  );
  const setTitle = () => {
    try {
      const conversa = conversaBrowserBrand();
      if (conversa) { document.title = conversa.title; return; }
      if (fundthredBrowserBrand.value) { document.title = fundthredBrowserBrand.value.title; return; }
      if (schoolCareBridgeBrowserBrand.value) { document.title = schoolCareBridgeBrowserBrand.value.title; return; }
      const website = publicBrowserBranding(window.location.hostname, router.currentRoute.value?.path);
      const publicTitle = router.currentRoute.value?.meta?.publicMarketingTitle || website?.title;
      if (typeof publicTitle === 'string' && publicTitle.trim()) {
        document.title = publicTitle;
        return;
      }
      const portalName = String(brandingStore.portalAgency?.name || '').trim();
      const platformName = String(brandingStore.platformBranding?.organization_name || '').trim();
      const slug =
        typeof router.currentRoute.value?.params?.organizationSlug === 'string'
          ? String(router.currentRoute.value.params.organizationSlug).trim()
          : '';

      const platformSelected = agencyStore.platformMode && !agencyStore.currentAgency && !slug;
      const base =
        brandingStore.displayName || (platformSelected ? PLATFORM_BRAND.name : portalName) ||
        platformName ||
        (slug ? slug.toUpperCase() : '') ||
        'Portal';

      document.title = base || 'Portal';
    } catch {
      // ignore
    }
  };

  const setFavicon = (url) => {
    try {
      const href = String(url || '').trim();
      if (!href) return;

      const iconEl = document.querySelector('#app-favicon');
      const appleEl = document.querySelector('#app-apple-touch-icon');

      if (iconEl) {
        iconEl.setAttribute('href', href);
      } else {
        const link = document.createElement('link');
        link.id = 'app-favicon';
        link.rel = 'icon';
        link.href = href;
        document.head.appendChild(link);
      }

      if (appleEl) {
        appleEl.setAttribute('href', href);
      } else {
        const link = document.createElement('link');
        link.id = 'app-apple-touch-icon';
        link.rel = 'apple-touch-icon';
        link.href = href;
        document.head.appendChild(link);
      }
    } catch {
      // ignore
    }
  };

  const setBrandingChrome = () => {
    setTitle();
    const conversa = conversaBrowserBrand();
    if (conversa) { setFavicon(conversa.favicon); return; }
    const tenantFav =
      publicBrowserBranding(window.location.hostname, router.currentRoute.value?.path)?.favicon ||
      tenantFaviconUrl(brandingStore.activeRouteSlug) ||
      tenantFaviconUrl(brandingStore.portalHostPortalUrl) ||
      tenantFaviconUrl(typeof window !== 'undefined' ? window.location.hostname : '') ||
      tenantFaviconUrl(brandingStore.portalAgency?.slug || brandingStore.portalAgency?.portal_url) ||
      tenantFaviconUrl(agencyStore.currentAgency?.slug || agencyStore.currentAgency?.portal_url);
    const platformSelected = authStore.isAuthenticated && agencyStore.platformMode && !agencyStore.currentAgency && !brandingStore.activeRouteSlug;
    const mark = fundthredBrowserBrand.value?.favicon || schoolCareBridgeBrowserBrand.value?.favicon || (platformSelected ? PLATFORM_BRAND.logo : tenantFav) || brandingStore.displayChromeIconUrl || brandingStore.displayLogoUrl;
    if (mark) setFavicon(mark);
  };

  watchEffect(setBrandingChrome);

  const applySavedAppearance = () => {
    const uid = authStore.user?.id;
    if (!uid || !applyStoredDarkMode(uid)) applyStoredDarkMode();
  };

  router.afterEach(() => {
    setTitle();
    applySavedAppearance();
  });

  try {
    await router.isReady();
  } catch (error) {
    // An intentional cross-origin redirect inside router.beforeEach calls
    // window.location.replace(...) + next(false), which rejects router.isReady()
    // with NavigationAborted. Swallow expected aborts instead of surfacing an
    // uncaught browser pageerror.
    if (
      window.__PT_EARLY_REDIRECT__ ||
      isNavigationFailure(error, NavigationFailureType.aborted)
    ) {
      return;
    }
    if (chunkRecovery.recover(error, pendingChunkReloadPath)) return;
    throw error;
  }

  applySavedAppearance();

  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(() => {});
  }

  app.mount('#app');
  document.getElementById('portal-startup-status')?.remove();
}
