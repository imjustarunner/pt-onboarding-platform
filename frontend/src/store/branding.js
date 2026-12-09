import { captureOrganizationNavigation } from '../utils/organizationNavigation.js';
import { AURICWELL_MARK_URL } from '../constants/auricwellBrand.js';
import { isMentalHealthPractice } from '../config/noteAidAccess.js';
import { PLATFORM_BRAND, normalizePlatformBranding } from '../config/platformBrand.js';
import { defineStore } from 'pinia';
import { resolveTenantPalette } from '../utils/tenantPalette';
import { ref, computed, reactive } from 'vue';
import { useAgencyStore } from './agency';
import { useAuthStore } from './auth';
import { getPortalUrl } from '../utils/subdomain';
import { resolveHostForAgencyLookup } from '../utils/subdomain';
import api from '../services/api';
import { loadFont } from '../utils/fontLoader';
import { getBackendBaseUrl, toUploadsUrl } from '../utils/uploadsUrl';
import { preloadImages } from '../utils/preloadImages';
import { isSchoolOnboardingDemoActive } from '../utils/schoolOnboardingDemoContext.js';
import { shouldApplyPortalAgencyThemeFirst as resolvePortalThemePriority } from '../utils/portalThemePriority.js';
import { guessPortalSlugFromHostname } from '../utils/orgScopedPath.js';
import { nluCompactMark, tenantFaviconUrl } from '../utils/tenantBrandAssets.js';

// In-flight deduplication + short TTL cache for fetchAgencyTheme.
// Prevents duplicate HTTP requests on redirect-chain navigations (/:slug → /:slug/login).
const _themeInflight = new Map();  // cacheKey → Promise
const _themeCache    = new Map();  // cacheKey → { data, ts }
const _themeFailUntil = new Map(); // cacheKey → ts (skip refetch until)
const THEME_CACHE_TTL_MS = 60000;
// After a theme fetch fails (e.g. 403 from an edge rate-block, or a network
// error), do NOT refetch the same portal for this long. Without this, a reactive
// re-trigger loops on /agencies/portal/:slug/theme, which both floods the console
// and keeps the edge block alive so branding never recovers (white screen).
const THEME_FAIL_COOLDOWN_MS = 30000;

/** Dedupe /fonts/public XHR: applyTheme can run often; same agency+family only needs one fetch per session. */
const _fontPublicLoadedKeys = new Set();
const _fontPublicInflight = new Map();

export const useBrandingStore = defineStore('branding', () => {
  const agencyStore = useAgencyStore();
  const authStore = useAuthStore();
  
  // Role-based computed properties
  const userRole = computed(() => authStore.user?.role || null);
  const isSuperAdmin = computed(() => userRole.value === 'super_admin');
  const isAgencyAdmin = computed(() => userRole.value === 'admin');
  
  // PlotTwistCo logo URL (for super admin)
  const plotTwistCoLogoUrl = computed(() => {
    // Plot Twist Co. flat mark stays clear at navigation sizes.
    return '/assets/ptco/logo-flat.webp';
  });
  
  // Branding mode: 'plotTwistCo', 'agency', or 'default'
  const brandingMode = computed(() => {
    if (isSuperAdmin.value) return 'plotTwistCo';
    if (isAgencyAdmin.value || agencyStore.currentAgency) return 'agency';
    return 'default';
  });
  
  // Show "powered by" for non-super-admin users
  const showPoweredBy = computed(() => {
    return !isSuperAdmin.value;
  });
  
  // Platform branding (fetched from API)
  const platformBranding = ref(null);
  const brandingVersion = ref(Date.now()); // Version for cache-busting logos
  const platformBrandingFetchSeq = ref(0);

  // Icon file-path cache for resolving *_icon_id when *_icon_path is missing.
  // IMPORTANT: Do NOT fetch the full /icons index (it can be huge and slow).
  const iconFilePathCache = ref({}); // { [id]: file_path }
  const iconFetchInFlight = new Map(); // id -> Promise<string|null>
  const iconFetchQueue = [];
  let activeIconFetches = 0;

  // All callers share the limit, including lazy resolutions during rendering.
  // Decorative icons must leave capacity for session and workspace requests.
  const drainIconFetchQueue = () => {
    while (activeIconFetches < 4 && iconFetchQueue.length) {
      const { key, resolve } = iconFetchQueue.shift();
      activeIconFetches++;
      void (async () => {
        let fp = null;
        try {
          const res = await api.get(`/icons/${encodeURIComponent(key)}`, { skipGlobalLoading: true });
          fp = res?.data?.file_path || null;
        } catch {
          // Best effort; the UI can render its fallback icon.
        } finally {
          iconFilePathCache.value = { ...iconFilePathCache.value, [key]: fp };
          iconFetchInFlight.delete(key);
          activeIconFetches--;
          resolve(fp);
          drainIconFetchQueue();
        }
      })();
    }
  };

  // Any authenticated user may resolve icon id → file path (GET /icons/:id is read-only; not the icon index).
  const canFetchIconsApi = computed(() => !!authStore.isAuthenticated);

  const iconFilePathById = (id) => {
    const key = String(id ?? '').trim();
    if (!key) return null;
    return iconFilePathCache.value?.[key] || null;
  };

  const iconUrlById = (id) => {
    const fp = iconFilePathById(id);
    if (!fp) {
      // Lazy, best-effort resolution: if a caller has an icon_id but we don't have the file_path yet,
      // kick off a fetch in the background (admins/support/super_admin only).
      try {
        const key = String(id ?? '').trim();
        if (key && canFetchIconsApi.value && !iconFetchInFlight.has(key) && !(key in (iconFilePathCache.value || {}))) {
          prefetchIconIds([key]);
        }
      } catch {
        // ignore
      }
      return null;
    }
    return toUploadsUrl(fp);
  };

  const prefetchIconIds = async (ids) => {
    try {
      if (!canFetchIconsApi.value) return;
      const list = Array.from(new Set((ids || []).map((x) => String(x ?? '').trim()).filter(Boolean)));
      if (list.length === 0) return;

      const tasks = list.map((key) => {
        if (iconFilePathCache.value?.[key]) return Promise.resolve(iconFilePathCache.value[key]);
        if (iconFetchInFlight.has(key)) return iconFetchInFlight.get(key);

        const p = new Promise((resolve) => iconFetchQueue.push({ key, resolve }));
        iconFetchInFlight.set(key, p);
        drainIconFetchQueue();
        return p;
      });

      await Promise.all(tasks);
    } catch {
      // ignore
    }
  };

  const cacheBrandingIconPaths = (branding) => {
    const paths = {};
    for (const [field, id] of Object.entries(branding || {})) {
      if (!field.endsWith('_icon_id') || id === null || id === undefined || id === '') continue;
      const path = branding[field.replace(/_id$/, '_path')];
      if (path) paths[String(id)] = path;
    }
    // The branding response already joins most icon paths. Reuse them instead
    // of issuing an authenticated request for every configured icon.
    iconFilePathCache.value = { ...iconFilePathCache.value, ...paths };
    // Resolve missing paths lazily through iconUrlById when a visible component
    // needs them. Fetching every configured platform icon floods portal startup
    // with artwork for settings and other pages the user has not opened.
  };

  // Portal agency (detected from subdomain)
  // For BYOD/custom domains we resolve the portal identifier from the request host via backend.
  // Known tenant hosts have an identity before any asynchronous theme request completes.
  const portalHostPortalUrl = ref(guessPortalSlugFromHostname() || getPortalUrl() || null);
  const portalAgency = ref(null);

  // Theme settings from portal agency
  const portalTheme = ref(null);

  /**
   * Reactive slug for the CURRENT ROUTE's organization prefix (e.g. "nlu", "itsco", "").
   * Set by the router guard's beforeEach on EVERY navigation so computeds re-fire correctly.
   * Using window.location.pathname is NOT reactive — that's why colors only changed once.
   */
  let themeRequest = 0;
  const activeRouteSlug = ref('');
  const activeWorkspaceSlug = computed(() => activeRouteSlug.value || portalHostPortalUrl.value || '');
  const setActiveRouteSlug = (slug) => {
    const next = String(slug || '').trim().toLowerCase();
    if (activeRouteSlug.value !== next) themeRequest++;
    activeRouteSlug.value = next;
  };

  /**
   * When true (Settings / OrganizationSettings routes), nav colors + logos follow
   * agencyStore.currentAgency or platform template — not _palettesBySlug[URL slug].
   * Otherwise superadmin on /itsco/admin/settings who picks NLU still sees ITSCO chrome from the path.
   */
  const settingsTenantPickerBrandingActive = ref(false);
  const setSettingsTenantPickerBrandingActive = (on) => {
    settingsTenantPickerBrandingActive.value = !!on;
  };

  /**
   * Palette cache: slug → colorPalette object.
   * Using Vue reactive() so that reading _palettesBySlug[slug] inside a computed
   * automatically creates a dependency — no manual version counter needed.
   * Persists across navigations: once fetched for a slug, any subsequent swap to
   * that slug resolves instantly without waiting for the async fetch.
   */
  const _palettesBySlug = reactive({});  // slug → colorPalette
  const _logosBySlug = reactive({});     // slug → logoUrl
  const _iconsBySlug = reactive({});     // slug → organization icon URL (favicon / nav mark)
  const _namesBySlug = reactive({});     // slug → agency display name
  const _themeSettingsBySlug = reactive({}); // slug → themeSettings (parallel to slug theme fetch)
  const _dashboardIconsBySlug = reactive({});
  const dashboardImageUrlsBySlug = new Map();
  const warmedDashboardImages = new Map();
  const applyDashboardIcons = (slug, manifest) => {
    if (!slug || !manifest) return;
    _dashboardIconsBySlug[slug] = manifest.fields || {};
    iconFilePathCache.value = { ...iconFilePathCache.value, ...(manifest.pathsById || {}) };
    const allUrls = Object.values(manifest.pathsById || {}).map(toUploadsUrl).filter(Boolean);
    dashboardImageUrlsBySlug.set(slug, allUrls);
    const urls = allUrls.filter(url => !warmedDashboardImages.has(url));
    // Start on the login page, alongside the logo. These same URLs are reused
    // by the dashboard, without authenticated per-icon API lookups.
    if (urls.length) {
      const ready = preloadImages(urls, { concurrency: 6, timeoutMs: 4000 }).catch(() => {});
      urls.forEach(url => warmedDashboardImages.set(url, ready));
    }
  };
  const prepareDashboardIcons = async () => {
    const slug = normalizePortalKey(activeWorkspaceSlug.value);
    const pending = [...new Set((dashboardImageUrlsBySlug.get(slug) || []).map(url => warmedDashboardImages.get(url)).filter(Boolean))];
    if (!pending.length) return;
    let timer;
    try {
      // Usually already cached while credentials were entered. Fast SSO gets a
      // short, bounded handoff; an unavailable image cannot trap someone here.
      await Promise.race([Promise.all(pending), new Promise(resolve => { timer = setTimeout(resolve, 1200); })]);
    } finally { clearTimeout(timer); }
  };

  const normalizePortalKey = (value) => String(value || '').trim().toLowerCase();
  const agencyPortalKey = (agency) => normalizePortalKey(agency?.slug || agency?.portal_url || agency?.portalUrl);

  const flatHostPortalSlug = () => {
    const hostSlug = normalizePortalKey(portalHostPortalUrl.value);
    if (!hostSlug || activeRouteSlug.value) return '';
    return hostSlug;
  };

  const portalAgencyMatchesSlug = (slug) => {
    const s = normalizePortalKey(slug);
    if (!s) return false;
    return normalizePortalKey(portalAgency.value?.slug || portalAgency.value?.portal_url || portalAgency.value?.portalUrl) === s;
  };

  const currentAgencyMatchesSlug = (slug) => {
    const s = normalizePortalKey(slug);
    if (!s) return false;
    return agencyPortalKey(agencyStore.currentAgency) === s;
  };

  const activePortalDisplayName = () => {
    if (settingsTenantPickerBrandingActive.value) return '';
    const slug = normalizePortalKey(activeWorkspaceSlug.value);
    if (!slug) return '';
    return _namesBySlug[slug]
      || (portalAgencyMatchesSlug(slug) && portalAgency.value?.name)
      || (currentAgencyMatchesSlug(slug) && agencyStore.currentAgency?.name)
      || slug.toUpperCase();
  };

  /**
   * Returns true when portalAgency's theme should override currentAgency.
   * Dedicated app hosts retain their branding unless an authenticated user
   * explicitly selects Platform context.
   */
  const shouldApplyPortalAgencyThemeFirst = () => {
    return resolvePortalThemePriority({
      hasPortalAgency: !!portalAgency.value,
      isAuthenticated: !!authStore.isAuthenticated,
      platformMode: !!agencyStore.platformMode,
      currentAgency: agencyStore.currentAgency,
      routeSlug: activeRouteSlug.value,
      portalSlug: portalAgency.value?.slug || portalAgency.value?.portal_url,
      hostImpliedSlug: portalHostPortalUrl.value
    });
  };
  
  // Fetch platform branding
  const loadPlatformBranding = async (forceRefresh = false) => {
    const seq = ++platformBrandingFetchSeq.value;
    try {
      // Add cache-busting parameter if force refresh is requested
      const params = forceRefresh ? { _t: Date.now() } : {};
      const response = await (await import('../services/api')).default.get('/platform-branding', { params, skipGlobalLoading: true });
      // Prevent stale/slow responses from clobbering newer platformBranding (race condition).
      if (seq !== platformBrandingFetchSeq.value) return;
      platformBranding.value = normalizePlatformBranding(response.data);
      // Update branding version to force logo refresh
      brandingVersion.value = Date.now();

      // Warm decorative assets in the background without holding the page loader.
      try {
        const pb = platformBranding.value || {};
        cacheBrandingIconPaths(pb);

        const paths = Object.entries(pb)
          .filter(([k, v]) => !!v && (k.endsWith('_logo_path') || k.endsWith('_logo_url')))
          .map(([, v]) => toUploadsUrl(String(v)))
          .filter(Boolean);
        void preloadImages(paths, { concurrency: 2, timeoutMs: 8000 }).catch(() => {});
      } catch {
        // ignore
      }
    } catch (err) {
      console.error('Failed to fetch platform branding:', err);
      // Don't let a failed/stale request wipe already-correct state.
      if (seq !== platformBrandingFetchSeq.value) return;
      if (!platformBranding.value) {
        // Use defaults only if we have nothing at all.
        platformBranding.value = {
          primary_color: PLATFORM_BRAND.primary,
          secondary_color: '#1D2633',
          accent_color: PLATFORM_BRAND.accent,
          success_color: '#2F8F83',
          background_color: '#F3F6FA',
          error_color: '#CC3D3D',
          warning_color: '#E6A700',
          tagline: 'People, services, and operations. Connected.'
        };
      }
    }
  };

  // App startup and BrandingProvider can ask together. Share the pending read,
  // while an explicit refresh still starts a new request and wins by sequence.
  let platformBrandingRequest = null;
  const fetchPlatformBranding = (forceRefresh = false) => {
    if (!forceRefresh && platformBrandingRequest) return platformBrandingRequest;
    const request = loadPlatformBranding(forceRefresh).finally(() => {
      if (platformBrandingRequest === request) platformBrandingRequest = null;
    });
    platformBrandingRequest = request;
    return request;
  };

  const setPlatformBrandingFromResponse = async (pb) => {
    // Treat direct-set as the newest state so older GETs can't overwrite it.
    platformBrandingFetchSeq.value++;
    platformBranding.value = pb || null;
    brandingVersion.value = Date.now();
    try {
      cacheBrandingIconPaths(pb);
    } catch {
      // ignore
    }
  };
  
  const currentThemeRequest = () => {
    const request = ++themeRequest;
    const navigationIsCurrent = captureOrganizationNavigation(authStore);
    return () => request === themeRequest && navigationIsCurrent();
  };

  // Fetch agency theme by portal URL.
  // Concurrent calls for the same slug+context share one in-flight request; results are
  // cached for THEME_CACHE_TTL_MS to absorb rapid re-navigations (e.g. redirect chains).
  const fetchAgencyTheme = async (portalUrl, options = {}) => {
    const isCurrent = currentThemeRequest();
    if (!portalUrl) {
      portalAgency.value = null;
      portalTheme.value = null;
      return;
    }

    const pageContext = String(options.pageContext || '').trim().toLowerCase();
    const cacheKey = JSON.stringify([authStore.user?.id, authStore.loginVisitId, portalUrl, pageContext]);

    // Apply cached theme immediately (zero-flash on rapid re-navigation)
    const cached = _themeCache.get(cacheKey);
    if (cached && Date.now() - cached.ts < THEME_CACHE_TTL_MS) {
      _applyThemeData(cached.data, portalUrl);
      return;
    }

    // Skip refetch while a recent failure is cooling down. This breaks the retry
    // loop that keeps re-hitting a 403'd/erroring theme endpoint. We keep whatever
    // branding is already applied (platform fallback) instead of hammering.
    if (Date.now() < (_themeFailUntil.get(cacheKey) || 0)) {
      return;
    }

    try {
      if (!_themeInflight.has(cacheKey)) {
        const params = pageContext ? { pageContext } : {};
        _themeInflight.set(cacheKey, api.get(`/agencies/portal/${portalUrl}/theme`, {
          params, skipGlobalLoading: true, timeout: 15000
        }).finally(() => _themeInflight.delete(cacheKey)));
      }
      const { data } = await _themeInflight.get(cacheKey);
      if (!isCurrent()) return;
      _themeCache.set(cacheKey, { data, ts: Date.now() });
      _themeFailUntil.delete(cacheKey);
      _applyThemeData(data, portalUrl);
    } catch (err) {
      if (!isCurrent()) return;
      const status = Number(err?.response?.status || 0);
      _themeFailUntil.set(cacheKey, Date.now() + THEME_FAIL_COOLDOWN_MS);
      if (import.meta.env.DEV && status !== 401 && status !== 403) {
        console.error('Failed to fetch agency theme:', err);
      }
      if (!portalTheme.value) portalAgency.value = null;
    }
  };

  const _applyThemeData = (data, portalUrl) => {
    applyDashboardIcons(String(portalUrl || '').trim().toLowerCase(), data.dashboardIcons);
    portalTheme.value = data;
    portalAgency.value = {
      name: data.agencyName,
      colorPalette: data.colorPalette || {},
      logoUrl: data.logoUrl,
      iconUrl: data.iconUrl || null,
      themeSettings: data.themeSettings || {},
      terminologySettings: data.terminologySettings || {},
      slug: String(portalUrl || '').trim().toLowerCase()
    };

    // Persist palette + logo by slug so any future navigation to this slug
    // resolves colors immediately from _palettesBySlug without waiting for a fetch.
    // Because _palettesBySlug is reactive(), Vue detects new keys being set and
    // automatically invalidates any computed that read _palettesBySlug[slugKey].
    const slugKey = String(portalUrl || '').trim().toLowerCase();
    if (slugKey) {
      const cp = data.colorPalette || {};
      if (Object.keys(cp).length > 0) {
        _palettesBySlug[slugKey] = cp;
      }
      if (data.logoUrl) {
        _logosBySlug[slugKey] = data.logoUrl;
      }
      if (data.agencyName) {
        _namesBySlug[slugKey] = data.agencyName;
      }
      if (data.iconUrl) {
        _iconsBySlug[slugKey] = data.iconUrl;
      } else {
        delete _iconsBySlug[slugKey];
      }
      _themeSettingsBySlug[slugKey] = data.themeSettings && typeof data.themeSettings === 'object'
        ? data.themeSettings
        : {};
    }

    applyTheme({ ...data, slug: portalUrl });
    const portalNorm = String(portalUrl || '').trim().toLowerCase();
    if (authStore.isAuthenticated && agencyStore.currentAgency && !shouldApplyPortalAgencyThemeFirst()) {
      const ag = agencyStore.currentAgency;
      const agKeys = [ag.slug, ag.portal_url, ag.portalUrl]
        .map((x) => String(x || '').trim().toLowerCase())
        .filter(Boolean);
      if (!portalNorm || agKeys.includes(portalNorm)) {
        syncDocumentThemeFromSelectedAgency();
      }
    }
  };

  /** Public marketing hub (/p/:slug) — theme from `/public/marketing-pages/:slug/theme`. */
  const fetchPublicMarketingHubTheme = async (hubSlug) => {
    const isCurrent = currentThemeRequest();
    const s = String(hubSlug || '').trim().toLowerCase();
    if (!s) {
      portalAgency.value = null;
      portalTheme.value = null;
      return;
    }
    try {
      const response = await api.get(`/public/marketing-pages/${encodeURIComponent(s)}/theme`, {
        params: {},
        skipGlobalLoading: true,
        skipAuthRedirect: true,
        timeout: 15000
      });
      if (!isCurrent()) return;
      portalTheme.value = response.data;
      portalAgency.value = {
        name: response.data.agencyName,
        colorPalette: response.data.colorPalette || {},
        logoUrl: response.data.logoUrl,
        iconUrl: response.data.iconUrl || null,
        themeSettings: response.data.themeSettings || {},
        terminologySettings: response.data.terminologySettings || {}
      };
      applyTheme(response.data);
    } catch (err) {
      if (!isCurrent()) return;
      const status = Number(err?.response?.status || 0);
      if (import.meta.env.DEV && status !== 401 && status !== 403) {
        console.error('Failed to fetch public marketing hub theme:', err);
      }
      portalAgency.value = null;
      portalTheme.value = null;
    }
  };
  
  // Apply theme to CSS variables
  const applyTheme = (themeData) => {
    const root = document.documentElement;
    const colorPalette = resolveTenantPalette(themeData.slug ?? activeWorkspaceSlug.value, themeData.colorPalette);
    const themeSettings = themeData.themeSettings || {};
    const brandingAgencyId = themeData.brandingAgencyId || themeData.agencyId || null;
    
    // Apply colors (accent falls back to primary so glows/buttons match when agencies only set one brand color).
    // Also set :root --primary/--secondary/--accent so var(--agency-*) and global fallbacks stay in sync when switching orgs.
    if (colorPalette.primary) {
      root.style.setProperty('--agency-primary-color', colorPalette.primary);
      root.style.setProperty('--primary', colorPalette.primary);
    }
    if (colorPalette.secondary) {
      root.style.setProperty('--agency-secondary-color', colorPalette.secondary);
      root.style.setProperty('--secondary', colorPalette.secondary);
    }
    if (colorPalette.accent) {
      root.style.setProperty('--agency-accent-color', colorPalette.accent);
      root.style.setProperty('--accent', colorPalette.accent);
    } else if (colorPalette.primary) {
      root.style.setProperty('--agency-accent-color', colorPalette.primary);
      root.style.setProperty('--accent', colorPalette.primary);
    }
    
    // Apply fonts (theme_settings.fontFamily or club palette font stored in color_palette.fontFamily)
    const resolvedFont = themeSettings.fontFamily || colorPalette.fontFamily;
    if (resolvedFont) {
      root.style.setProperty('--agency-font-family', resolvedFont);
    }
    
    // Apply login background
    if (themeSettings.loginBackground) {
      root.style.setProperty('--agency-login-background', themeSettings.loginBackground);
    } else if (colorPalette.primary) {
      // Use primary color as gradient if no background specified
      root.style.setProperty('--agency-login-background', `linear-gradient(135deg, ${colorPalette.primary} 0%, ${colorPalette.secondary || colorPalette.primary} 100%)`);
    }

    // Best-effort: if this font family refers to an uploaded font, load it so the CSS family resolves.
    // This is important for portal/login screens where we don't have auth but still need branded fonts.
    if (resolvedFont) {
      const extractFamily = (cssValue) => {
        const s = String(cssValue || '').trim();
        const m = s.match(/^['"]([^'"]+)['"]/);
        if (m?.[1]) return m[1];
        return s.split(',')[0].trim().replace(/^['"]|['"]$/g, '');
      };

      const familyName = extractFamily(resolvedFont);
      if (familyName) {
        const dedupeKey = `${String(brandingAgencyId ?? '')}:${familyName}`;
        if (!_fontPublicLoadedKeys.has(dedupeKey)) {
          const existing = _fontPublicInflight.get(dedupeKey);
          if (existing) {
            existing.catch(() => {});
          } else {
            const req = api
              .get('/fonts/public', {
                params: { agencyId: brandingAgencyId || undefined, familyName },
                skipAuthRedirect: true,
                skipGlobalLoading: true
              })
              .then((res) => {
                const fonts = res.data || [];
                if (Array.isArray(fonts) && fonts.length > 0) {
                  loadFont(fonts[0]).catch(() => {});
                }
                _fontPublicLoadedKeys.add(dedupeKey);
              })
              .catch(() => {})
              .finally(() => {
                _fontPublicInflight.delete(dedupeKey);
              });
            _fontPublicInflight.set(dedupeKey, req);
          }
        }
      }
    }
  };

  /**
   * Push selected agency palette to documentElement so :root --agency-* / --primary match store computeds.
   * Call after hydrate when switching orgs (dropdown) or after route theme when slug matches currentAgency.
   * @param {{ skipRouteSlugGuard?: boolean }} [options] - When true (e.g. /admin/settings tenant picker), apply
   *   currentAgency theme even if URL slug is a different org — otherwise ITSCO URL + PlotTwist picker stays ITSCO-colored.
   */
  const syncDocumentThemeFromSelectedAgency = (options = {}) => {
    const skipRouteSlugGuard = options.skipRouteSlugGuard === true;
    if (isSchoolOnboardingDemoActive()) return;
    if (!authStore.isAuthenticated) return;
    const a = agencyStore.currentAgency;
    if (!a?.id) return;
    if (!skipRouteSlugGuard) {
      // Guard: if we're on a slug-prefixed route for a DIFFERENT org (e.g. superadmin on
      // /nlu/admin/... while currentAgency is still ITSCO), do NOT clobber the route's theme.
      // Only fall back to portalAgency.slug when no activeRouteSlug is set — otherwise a stale
      // portalAgency from an aborted rapid org switch blocks restoring the active route's palette.
      const routeSlug = activeRouteSlug.value;
      const agSlug = String(a.slug || a.portal_url || a.portalUrl || '').trim().toLowerCase();
      if (routeSlug) {
        if (agSlug && agSlug !== routeSlug) return;
      } else if (portalAgency.value?.slug) {
        const pSlug = String(portalAgency.value.slug).trim().toLowerCase();
        if (agSlug && pSlug && agSlug !== pSlug) return;
      }
    }
    let colorPalette = {};
    let themeSettings = {};
    try {
      colorPalette =
        typeof a.color_palette === 'string' ? JSON.parse(a.color_palette || '{}') : (a.color_palette || {});
    } catch {
      colorPalette = {};
    }
    try {
      themeSettings =
        typeof a.theme_settings === 'string' ? JSON.parse(a.theme_settings || '{}') : (a.theme_settings || {});
    } catch {
      themeSettings = {};
    }
    colorPalette = resolveTenantPalette(a.slug || a.portal_url || a.portalUrl, colorPalette);
    const pb = platformBranding.value || {};
    const mergedPalette = {
      ...colorPalette,
      primary: colorPalette.primary || pb.primary_color,
      secondary: colorPalette.secondary || pb.secondary_color,
      accent: colorPalette.accent || colorPalette.primary || pb.accent_color
    };
    const mergedThemeSettings = {
      ...themeSettings,
      ...(colorPalette.fontFamily && !themeSettings.fontFamily
        ? { fontFamily: colorPalette.fontFamily }
        : {})
    };
    // Club affiliations store uploaded fonts on the parent tenant (SSC/SSTC), not the club row.
    // Font resolution for /fonts/public must use that tenant id or custom faces won't load.
    const orgType = String(a.organization_type || '').toLowerCase();
    const parentTenantId = Number(a.affiliated_agency_id || 0) || null;
    const fontBrandingAgencyId =
      (orgType === 'affiliation' || orgType === 'clubwebapp') && parentTenantId ? parentTenantId : a.id;
    applyTheme({
      colorPalette: mergedPalette,
      slug: a.slug || a.portal_url || a.portalUrl || '',
      themeSettings: mergedThemeSettings,
      brandingAgencyId: fontBrandingAgencyId,
      agencyId: a.id
    });
  };

  /** Re-apply platform default colors to :root when superadmin leaves a tenant (Platform chip). */
  const syncDocumentThemeFromPlatformBranding = async () => {
    if (!authStore.isAuthenticated) return;
    const isCurrent = currentThemeRequest();
    if (!platformBranding.value) {
      await fetchPlatformBranding(false);
    }
    if (!isCurrent()) return;
    const pb = platformBranding.value;
    if (!pb) return;
    applyTheme({
      slug: '',
      colorPalette: {
        primary: pb.primary_color || PLATFORM_BRAND.primary,
        secondary: pb.secondary_color || '#1D2633',
        accent: pb.accent_color || pb.primary_color || PLATFORM_BRAND.accent
      },
      themeSettings: {},
      brandingAgencyId: null,
      agencyId: null
    });
    try {
      document.documentElement.style.removeProperty('--agency-font-family');
    } catch {
      // ignore
    }
  };

  const setPortalThemeData = (themeData) => {
    if (!themeData) return;
    themeRequest++;
    portalTheme.value = themeData;
    const slugKey = String(
      themeData.slug ||
      themeData.portalSlug ||
      activeRouteSlug.value ||
      portalHostPortalUrl.value ||
      ''
    ).trim().toLowerCase();
    applyDashboardIcons(slugKey, themeData.dashboardIcons);
    portalAgency.value = {
      name: themeData.agencyName || themeData.name || portalAgency.value?.name || null,
      colorPalette: themeData.colorPalette || {},
      logoUrl: themeData.logoUrl || null,
      iconUrl: themeData.iconUrl || null,
      themeSettings: themeData.themeSettings || {},
      terminologySettings: themeData.terminologySettings || {},
      slug: slugKey || portalAgency.value?.slug || portalHostPortalUrl.value || null
    };

    if (slugKey) {
      const cp = themeData.colorPalette || {};
      if (Object.keys(cp).length > 0) {
        _palettesBySlug[slugKey] = cp;
      }
      if (themeData.logoUrl) {
        _logosBySlug[slugKey] = themeData.logoUrl;
      }
      if (themeData.agencyName || themeData.name) {
        _namesBySlug[slugKey] = themeData.agencyName || themeData.name;
      }
      if (themeData.iconUrl) {
        _iconsBySlug[slugKey] = themeData.iconUrl;
      } else {
        delete _iconsBySlug[slugKey];
      }
      _themeSettingsBySlug[slugKey] = themeData.themeSettings && typeof themeData.themeSettings === 'object'
        ? themeData.themeSettings
        : {};
    }

    applyTheme(themeData);
  };

  const setPortalThemeFromLoginTheme = (loginTheme) => {
    if (!loginTheme?.agency) return;
    setPortalThemeData({
      brandingAgencyId: loginTheme.agency.brandingAgencyId || null,
      portalOrganizationId: loginTheme.agency.portalOrganizationId || null,
      dashboardIcons: loginTheme.agency.dashboardIcons || null,
      agencyName: loginTheme.agency.name,
      colorPalette: loginTheme.agency.colorPalette || {},
      logoUrl: loginTheme.agency.logoUrl || null,
      iconUrl: loginTheme.agency.iconUrl || null,
      themeSettings: loginTheme.agency.themeSettings || {},
      terminologySettings: loginTheme.agency.terminologySettings || {}
    });
  };

  const clearPortalTheme = () => {
    themeRequest++;
    portalAgency.value = null;
    portalTheme.value = null;

    // Clear any agency-specific CSS variables to avoid “flash” when returning to /login
    const root = document.documentElement;
    root.style.removeProperty('--agency-primary-color');
    root.style.removeProperty('--agency-secondary-color');
    root.style.removeProperty('--agency-accent-color');
    root.style.removeProperty('--agency-font-family');
    root.style.removeProperty('--agency-login-background');
  };

  const clearPortalHostOverride = () => {
    portalHostPortalUrl.value = null;
    try {
      const host = window.location.hostname;
      sessionStorage.removeItem(`__pt_portal_host__:${host}`);
    } catch {
      // ignore
    }
  };
  
  // In-flight guard: deduplicate concurrent initializePortalTheme calls (avoids canceled requests).
  let portalThemeInitPromise = null;

  // Initialize portal theme on app load
  const initializePortalTheme = async () => {
    // /p sites own their branding and may exist before (or without) a tenant.
    // Do not infer an agency from their hostname or reuse a cached tenant theme.
    if (/^\/p\/[^/]+(?:\/|$)/.test(window.location.pathname)) return;
    if (portalThemeInitPromise) return portalThemeInitPromise;

    const navigationIsCurrent = captureOrganizationNavigation(authStore);
    const applyHostTheme = (portal) => {
      if (navigationIsCurrent() && (!activeRouteSlug.value || activeRouteSlug.value === portal)) return fetchAgencyTheme(portal);
    };
    portalThemeInitPromise = (async () => {
      try {
        // Local dev hosts must never be treated as a BYOD/custom-domain portal.
        // If `__pt_portal_host__:localhost` (or similar) was previously cached, it can cause the app
        // to "stick" to an unrelated org (often a school portal) and show the wrong icon/theme.
        const rawHost = String(window.location.hostname || '').trim().toLowerCase();
        const isLoopback =
          rawHost === 'localhost' ||
          rawHost === '127.0.0.1' ||
          rawHost === '0.0.0.0' ||
          rawHost === '::1';
        if (isLoopback) {
          portalHostPortalUrl.value = null;
          try {
            const cacheKey = `__pt_portal_host__:${rawHost}`;
            sessionStorage.removeItem(cacheKey);
            localStorage.removeItem(cacheKey);
          } catch {
            /* ignore */
          }
          return;
        }

        // 1) Subdomain pattern: <portal>.app.<base-domain>
        const subdomainPortal = getPortalUrl();
        if (subdomainPortal) {
          portalHostPortalUrl.value = subdomainPortal;
          try {
            const cacheKey = `__pt_portal_host__:${window.location.hostname}`;
            const payload = JSON.stringify({ portalUrl: subdomainPortal, ts: Date.now() });
            sessionStorage.setItem(cacheKey, payload);
            localStorage.setItem(cacheKey, payload);
          } catch {
            /* ignore */
          }
          await applyHostTheme(subdomainPortal);
          return;
        }

        // 2) Custom domain pattern: app.agency2.com -> resolve via backend by Host header.
        const host = window.location.hostname;
        const cacheKey = `__pt_portal_host__:${host}`;
        // Check sessionStorage first, fall back to localStorage so the mapping
        // survives cookie-clear / session-clear events that wipe sessionStorage.
        const cachedRaw = sessionStorage.getItem(cacheKey) || localStorage.getItem(cacheKey);
        if (cachedRaw) {
          try {
            const cached = JSON.parse(cachedRaw);
            const cachedPortal = String(cached?.portalUrl || '').trim();
            if (cachedPortal) {
              portalHostPortalUrl.value = cachedPortal;
              try {
                sessionStorage.setItem(cacheKey, cachedRaw);
                localStorage.setItem(cacheKey, cachedRaw);
              } catch { /* ignore */ }
              await applyHostTheme(cachedPortal);
              return;
            }
          } catch { /* malformed cache entry — fall through to network */ }
        }

        // Call backend to resolve host -> portalUrl.
        // Pass host explicitly when API is on a different domain (e.g. app.itsco.health frontend
        // calling Cloud Run API) so the backend can resolve custom domains correctly.
        const clientHost = resolveHostForAgencyLookup(window.location.hostname);
        const resp = await api.get('/agencies/resolve', {
          params: { host: clientHost, _t: Date.now() },
          skipGlobalLoading: true,
          timeout: 15000
        });
        const resolved = String(resp?.data?.portalUrl || '').trim();
        // Fallback: app.{portal}.health → portal (e.g. app.itsco.health → itsco) when
        // agency_custom_domains has no row. Keeps flat-path routing consistent.
        let portal = resolved;
        if (!portal) {
          try {
            portal = String(guessPortalSlugFromHostname(host) || '').trim();
          } catch {
            portal = '';
          }
        }
        if (portal) {
          portalHostPortalUrl.value = portal;
          const payload = JSON.stringify({ portalUrl: portal, ts: Date.now() });
          try {
            sessionStorage.setItem(cacheKey, payload);
            localStorage.setItem(cacheKey, payload);
          } catch {
            // ignore
          }
          await applyHostTheme(portal);
        }
      } catch {
        // best effort; do not block app load
      } finally {
        portalThemeInitPromise = null;
      }
    })();

    return portalThemeInitPromise;
  };

  /**
   * Resolve which agency's palette to use for color computeds.
   * Priority (highest → lowest):
   *   1. portalAgency (fetched from route slug) when slug matches current URL
   *   2. currentAgency (the agency the user explicitly selected in the brand switcher)
   *   3. platformBranding fallback
   * This ensures /nlu/... always shows NLU colors even when currentAgency is ITSCO.
   */
  const _parseAgencyColorPalette = (agency) => {
    if (!agency?.id) return null;
    const raw = agency.color_palette ?? agency.colorPalette;
    if (!raw) return null;
    try {
      const p = typeof raw === 'string' ? JSON.parse(raw) : raw;
      if (p && typeof p === 'object' && Object.keys(p).length > 0) return p;
    } catch {
      /* ignore */
    }
    return null;
  };

  const _resolveStoredPalette = () => {
    // Dedicated hosts use /login without an activeRouteSlug. Guest portal identity
    // must win over a saved Platform selection or another tenant.
    if (shouldApplyPortalAgencyThemeFirst() && !settingsTenantPickerBrandingActive.value) {
      const palette = portalAgency.value?.colorPalette || portalTheme.value?.colorPalette;
      if (palette && Object.keys(palette).length) return { palette, source: 'portal' };
    }
    if (authStore.isAuthenticated && agencyStore.platformMode && !agencyStore.currentAgency && !activeWorkspaceSlug.value) {
      return { palette: { primary: PLATFORM_BRAND.primary, secondary: PLATFORM_BRAND.secondary, accent: PLATFORM_BRAND.accent }, source: 'platform' };
    }
    if (settingsTenantPickerBrandingActive.value) {
      const fromAgency = _parseAgencyColorPalette(agencyStore.currentAgency);
      if (fromAgency) return { palette: fromAgency, source: 'currentAgency' };
      const pb = platformBranding.value;
      if (pb) {
        return {
          palette: {
            primary: pb.primary_color || PLATFORM_BRAND.primary,
            secondary: pb.secondary_color || '#1D2633',
            accent: pb.accent_color || pb.primary_color || PLATFORM_BRAND.accent
          },
          source: 'platform'
        };
      }
      return { palette: null, source: 'platform' };
    }

    // Hogwarts school-onboarding demo: always use affiliated tenant (ITSCO) palette.
    // BrandingProvider binds --primary from this computed; without this, platform colors win
    // even when applyTheme() already wrote ITSCO green onto :root.
    if (isSchoolOnboardingDemoActive()) {
      const demoSlug = String(activeRouteSlug.value || portalAgency.value?.slug || 'itsco').trim().toLowerCase();
      const cachedDemo = demoSlug ? _palettesBySlug[demoSlug] : null;
      if (cachedDemo && typeof cachedDemo === 'object' && Object.keys(cachedDemo).length > 0) {
        return { palette: cachedDemo, source: 'portal' };
      }
      const portalCp = portalAgency.value?.colorPalette;
      if (portalCp && typeof portalCp === 'object' && Object.keys(portalCp).length > 0) {
        return { palette: portalCp, source: 'portal' };
      }
      const themeCp = portalTheme.value?.colorPalette;
      if (themeCp && typeof themeCp === 'object' && Object.keys(themeCp).length > 0) {
        return { palette: themeCp, source: 'portal' };
      }
    }

    const routeSlug = activeRouteSlug.value;

    // 1. Route-slug cached palette — reactive because _palettesBySlug is reactive().
    //    Persists across swaps; no race with portalAgency.slug.
    if (routeSlug) {
      const cached = _palettesBySlug[routeSlug];
      if (cached && typeof cached === 'object' && Object.keys(cached).length > 0) {
        return { palette: cached, source: 'portal' };
      }
    }

    const hostSlug = flatHostPortalSlug();
    if (hostSlug) {
      const cached = _palettesBySlug[hostSlug];
      if (cached && typeof cached === 'object' && Object.keys(cached).length > 0) {
        return { palette: cached, source: 'portal' };
      }
      if (portalAgencyMatchesSlug(hostSlug)) {
        const portalCp = portalAgency.value?.colorPalette;
        if (portalCp && typeof portalCp === 'object' && Object.keys(portalCp).length > 0) {
          return { palette: portalCp, source: 'portal' };
        }
      }
    }

    // 2. currentAgency palette — available immediately after selectAgencyBrand hydrates.
    //    API may return color_palette (snake) OR colorPalette (camel) depending on endpoint.
    const agency = agencyStore.currentAgency;
    if (activeWorkspaceSlug.value && !currentAgencyMatchesSlug(activeWorkspaceSlug.value)) {
      return { palette: null, source: 'workspace-pending' };
    }
    const pAg = _parseAgencyColorPalette(agency);
    if (pAg) return { palette: pAg, source: 'currentAgency' };

    return { palette: null, source: 'platform' };
  };

  const _resolveActivePalette = () => {
    const result = _resolveStoredPalette();
    const agency = agencyStore.currentAgency;
    const slug = settingsTenantPickerBrandingActive.value
      ? agency?.slug || agency?.portal_url || agency?.portalUrl
      : activeWorkspaceSlug.value || (result.source === 'currentAgency' ? agency?.slug || agency?.portal_url || agency?.portalUrl : '');
    return { ...result, palette: resolveTenantPalette(slug, result.palette) };
  };

  /** Theme settings from the same workspace, including extended-color opt-in. */
  const _resolveActiveThemeSettings = () => {
    if (settingsTenantPickerBrandingActive.value) {
      const agency = agencyStore.currentAgency;
      if (agency?.id) {
        const raw = agency.theme_settings ?? agency.themeSettings;
        if (raw) {
          try {
            return typeof raw === 'string' ? JSON.parse(raw) : raw;
          } catch {
            return {};
          }
        }
      }
      return {};
    }
    const routeSlug = activeRouteSlug.value;
    if (routeSlug) {
      const cached = _themeSettingsBySlug[routeSlug];
      if (cached && typeof cached === 'object') return cached;
    }
    const hostSlug = flatHostPortalSlug();
    if (hostSlug) {
      const cached = _themeSettingsBySlug[hostSlug];
      if (cached && typeof cached === 'object') return cached;
      if (portalAgencyMatchesSlug(hostSlug) && portalAgency.value?.themeSettings) {
        return portalAgency.value.themeSettings || {};
      }
    }
    const agency = agencyStore.currentAgency;
    if (activeWorkspaceSlug.value && !currentAgencyMatchesSlug(activeWorkspaceSlug.value)) return {};
    if (agency) {
      const raw = agency.theme_settings ?? agency.themeSettings;
      if (raw) {
        try {
          return typeof raw === 'string' ? JSON.parse(raw) : raw;
        } catch {
          return {};
        }
      }
    }
    return {};
  };

  /** When false, only primary/secondary/accent drive UI; extended palette keys are ignored (still saved on the org). */
  const useExtendedBrandingColors = computed(() => {
    const ts = _resolveActiveThemeSettings();
    return ts?.useExtendedBrandingColors !== false;
  });

  // Primary color based on branding mode
  const primaryColor = computed(() => {
    const { palette } = _resolveActivePalette();
    return palette?.primary || (activeWorkspaceSlug.value ? '#333333' : platformBranding.value?.primary_color || PLATFORM_BRAND.primary);
  });

  // Secondary color based on branding mode
  const secondaryColor = computed(() => {
    const { palette } = _resolveActivePalette();
    return palette?.secondary || (activeWorkspaceSlug.value ? '#555555' : platformBranding.value?.secondary_color || '#1D2633');
  });
  
  // Accent color based on branding mode
  const accentColor = computed(() => {
    const { palette } = _resolveActivePalette();
    return palette?.accent || palette?.primary || (activeWorkspaceSlug.value ? '#333333' : platformBranding.value?.accent_color || PLATFORM_BRAND.accent);
  });

  // Helper: get parsed palette from agency or portal (agency/portal overrides platform)
  const getPalette = () => {
    const { palette } = _resolveActivePalette();
    return palette;
  };

  // Extended palette (optional overrides; fallbacks preserve existing display)
  const primaryHover = computed(() => {
    const p = getPalette();
    if (useExtendedBrandingColors.value) {
      const v = p?.primaryHover || p?.primary_hover;
      if (v) return v;
    }
    return primaryColor.value; // fallback: same as primary (no change)
  });

  const backgroundColor = computed(() => {
    const p = getPalette();
    if (useExtendedBrandingColors.value) {
      const v = p?.backgroundColor || p?.background || p?.background_color;
      if (v) return v;
    }
    // Tenant selected: never inherit Platform HQ background (often near-black).
    if (agencyStore.currentAgency?.id && !agencyStore.platformMode) {
      return '#F3F6FA';
    }
    return platformBranding.value?.background_color || '#F3F6FA';
  });

  const secondaryBackground = computed(() => {
    const p = getPalette();
    if (useExtendedBrandingColors.value) {
      const v = p?.secondaryBackground || p?.secondary_background;
      if (v) return v;
    }
    return '#FFFFFF';
  });

  const dividerColor = computed(() => {
    const p = getPalette();
    if (useExtendedBrandingColors.value) {
      const v = p?.dividerColor || p?.divider || p?.divider_color;
      if (v) return v;
    }
    return '#E3E8EF';
  });

  const successColor = computed(() => {
    const p = getPalette();
    if (useExtendedBrandingColors.value) {
      const v = p?.successColor || p?.success || p?.success_color;
      if (v) return v;
    }
    return platformBranding.value?.success_color || '#2F8F83';
  });

  const dataNumbersColor = computed(() => {
    const p = getPalette();
    if (useExtendedBrandingColors.value) {
      const v = p?.dataNumbersColor || p?.dataNumbers || p?.data_numbers_color;
      if (v) return v;
    }
    return secondaryColor.value;
  });

  const textPrimaryColor = computed(() => {
    const p = getPalette();
    if (useExtendedBrandingColors.value) {
      const v = p?.textPrimary || p?.text_primary;
      if (v) return v;
    }
    return secondaryColor.value; // current behavior: text-primary uses secondary
  });

  const textSecondaryColor = computed(() => {
    const p = getPalette();
    if (useExtendedBrandingColors.value) {
      const v = p?.textSecondary || p?.text_secondary;
      if (v) return v;
    }
    return '#526174'; // Body copy stays neutral; accent is reserved for actions.
  });

  const textMutedColor = computed(() => {
    const p = getPalette();
    if (useExtendedBrandingColors.value) {
      const v = p?.textMuted || p?.text_muted;
      if (v) return v;
    }
    return '#8A97A6';
  });

  // Tagline
  const betaFeedbackEnabled = computed(() => !!platformBranding.value?.beta_feedback_enabled);

  const tagline = computed(() => {
    return platformBranding.value?.tagline || 'People, services, and operations. Connected.';
  });

  // Logo URL: Portal (when applicable), then selected org, then platform template for super_admin
  const logoUrl = computed(() => {
    const routeSlug = activeRouteSlug.value;
    // _logosBySlug is reactive() so reading [routeSlug] here creates a dep automatically.
    if (routeSlug && _logosBySlug[routeSlug]) {
      return _logosBySlug[routeSlug];
    }
    // Legacy fallback: portalAgency (kept for non-slug routes / portal host context)
    if (portalAgency.value?.logoUrl && !routeSlug) {
      return portalAgency.value.logoUrl;
    }
    const agency = agencyStore.currentAgency;
    if (agency?.logo_path) {
      return toUploadsUrl(agency.logo_path);
    }
    if (agency?.icon_file_path) {
      return toUploadsUrl(agency.icon_file_path);
    }
    if (agency?.logo_url) {
      if (agency.logo_url.startsWith('http://') || agency.logo_url.startsWith('https://')) {
        return agency.logo_url;
      }
      if (agency.logo_url.startsWith('/assets/')) {
        return agency.logo_url;
      }
      const apiBase = getBackendBaseUrl();
      return `${apiBase}${agency.logo_url.startsWith('/') ? '' : '/'}${agency.logo_url}`;
    }
    if (isSuperAdmin.value) {
      if (platformBranding.value?.organization_logo_url) {
        if (import.meta.env.DEV) {
          console.log('[Branding] Using organization_logo_url:', platformBranding.value.organization_logo_url);
        }
        return platformBranding.value.organization_logo_url;
      }
      if (platformBranding.value?.organization_logo_path) {
        const u = toUploadsUrl(platformBranding.value.organization_logo_path);
        if (import.meta.env.DEV) {
          console.log('[Branding] Constructed logoUrl from path:', {
            originalPath: platformBranding.value.organization_logo_path,
            finalUrl: u
          });
        }
        return u;
      }
      if (platformBranding.value?.organization_logo_icon_path) {
        return toUploadsUrl(String(platformBranding.value.organization_logo_icon_path));
      }
      if (platformBranding.value?.organization_logo_icon_id) {
        const url = iconUrlById(platformBranding.value.organization_logo_icon_id);
        if (url) return url;
      }
      if (import.meta.env.DEV) {
        console.warn('[Branding] No platform logo available for logoUrl:', {
          hasOrgLogoUrl: !!platformBranding.value?.organization_logo_url,
          hasOrgLogoPath: !!platformBranding.value?.organization_logo_path,
          hasOrgLogoIconPath: !!platformBranding.value?.organization_logo_icon_path,
          hasOrgLogoIconId: !!platformBranding.value?.organization_logo_icon_id
        });
      }
      return null;
    }
    return null;
  });
  
  // Helper function to add cache-busting parameter to URL
  const addCacheBuster = (url) => {
    if (!url) return url;
    // Only add cache buster if URL doesn't already have query params
    // or if it's a local upload (not external URL)
    const isLocalUpload = url.includes('/uploads/') || url.startsWith('/');
    const hasQuery = url.includes('?');
    if (isLocalUpload && !hasQuery) {
      // Add branding version as cache buster for uploaded logos
      const separator = url.includes('?') ? '&' : '?';
      return `${url}${separator}v=${brandingVersion.value}`;
    }
    // For external URLs, add cache buster if no query params exist
    if (!hasQuery && !url.startsWith('http')) {
      return `${url}?v=${brandingVersion.value}`;
    }
    // For external URLs with existing query params, append version
    if (hasQuery && url.startsWith('http')) {
      return `${url}&v=${brandingVersion.value}`;
    }
    return url;
  };

  const agencyBrandAsset = (agency, compact) => {
    if (!agency) return null;
    const nluIcon = compact && nluCompactMark(agency.slug || agency.portal_url, agency.name);
    if (nluIcon) return nluIcon;
    const icon = agency.icon_file_path ? toUploadsUrl(agency.icon_file_path)
      : iconUrlById(agency.icon_id ?? agency.iconId);
    const rawLogo = agency.logo_url || agency.logoUrl;
    const logo = agency.logo_path ? toUploadsUrl(agency.logo_path)
      : rawLogo ? (/^(https?:|\/assets\/|\/logos\/)/.test(rawLogo) ? rawLogo : toUploadsUrl(rawLogo)) : null;
    return compact ? icon || logo : logo || icon;
  };

  // A tenant workspace may use only its own resolved assets. Missing compact icons
  // fall back to the tenant logo, never the platform mark or another selected tenant.
  const resolvedBrandAsset = (compact) => {
    const slug = settingsTenantPickerBrandingActive.value ? '' : normalizePortalKey(activeWorkspaceSlug.value);
    if (slug) {
      const nluIcon = compact && nluCompactMark(slug);
      if (nluIcon) return nluIcon;
      const portal = portalAgencyMatchesSlug(slug) ? portalAgency.value : null;
      const agency = currentAgencyMatchesSlug(slug) ? agencyStore.currentAgency : null;
      const logo = _logosBySlug[slug] || portal?.logoUrl;
      const icon = _iconsBySlug[slug] || portal?.iconUrl;
      return addCacheBuster(
        (compact ? icon || logo : logo || icon)
        || agencyBrandAsset(agency, compact)
        || tenantFaviconUrl(slug)
        || null
      );
    }
    const selectedAsset = agencyBrandAsset(agencyStore.currentAgency, compact);
    if (selectedAsset) return addCacheBuster(selectedAsset);
    const pb = platformBranding.value || {};
    const icon = pb.organization_logo_icon_path ? toUploadsUrl(pb.organization_logo_icon_path)
      : iconUrlById(pb.organization_logo_icon_id);
    const logo = pb.organization_logo_url
      || (pb.organization_logo_path ? toUploadsUrl(pb.organization_logo_path) : null);
    return addCacheBuster(compact ? icon || logo || PLATFORM_BRAND.logo : logo || icon || PLATFORM_BRAND.logo);
  };

  const displayLogoUrl = computed(() => resolvedBrandAsset(false));
  const displayChromeIconUrl = computed(() => resolvedBrandAsset(true));

  /** Dedicated mark for the small platform-level loading overlay (Assets: platformload). */
  const displayPlatformLoadIconUrl = computed(() => {
    const pb = platformBranding.value;
    if (!pb) return null;
    if (pb.platform_load_icon_path) {
      return addCacheBuster(toUploadsUrl(String(pb.platform_load_icon_path)));
    }
    if (pb.platform_load_icon_id) {
      const url = iconUrlById(pb.platform_load_icon_id);
      if (url) return addCacheBuster(url);
    }
    return null;
  });

  /** Fullscreen art for platform HQ loading / route swaps (Assets: fullscreenloadplatform). */
  const displayPlatformFullscreenLoadIconUrl = computed(() => {
    const pb = platformBranding.value;
    if (!pb) return null;
    if (pb.platform_fullscreen_load_icon_path) {
      return addCacheBuster(toUploadsUrl(String(pb.platform_fullscreen_load_icon_path)));
    }
    if (pb.platform_fullscreen_load_icon_id) {
      const url = iconUrlById(pb.platform_fullscreen_load_icon_id);
      if (url) return addCacheBuster(url);
    }
    return null;
  });
  
  // Get theme settings (fonts, login background, etc.)
  const themeSettings = computed(() => {
    if (settingsTenantPickerBrandingActive.value) {
      return _resolveActiveThemeSettings();
    }
    if (shouldApplyPortalAgencyThemeFirst() && portalAgency.value?.themeSettings) {
      return portalAgency.value.themeSettings;
    }
    const a = agencyStore.currentAgency;
    if (a?.theme_settings) {
      try {
        return typeof a.theme_settings === 'string'
          ? JSON.parse(a.theme_settings)
          : (a.theme_settings || {});
      } catch {
        return {};
      }
    }
    return portalAgency.value?.themeSettings || {};
  });
  
  // Get login background
  const loginBackground = computed(() => {
    const settings = themeSettings.value;
    if (settings.loginBackground) {
      return settings.loginBackground;
    }
    // Fallback to gradient from primary color
    const primary = primaryColor.value;
    const secondary = secondaryColor.value;
    return `linear-gradient(135deg, ${primary} 0%, ${secondary} 100%)`;
  });
  
  // Get font family
  const fontFamily = computed(() => {
    const settings = themeSettings.value;
    return settings.fontFamily || null;
  });

  const agencyName = computed(() => {
    const portalName = activePortalDisplayName();
    if (portalName) return portalName;
    return agencyStore.currentAgency?.name || platformBranding.value?.organization_name || '';
  });
  
  // Display name for branding
  const displayName = computed(() => {
    const portalName = activePortalDisplayName();
    if (portalName) return portalName;
    if (isSuperAdmin.value) {
      return (
        agencyStore.currentAgency?.name ||
        platformBranding.value?.organization_name ||
        ''
      );
    }
    return agencyStore.currentAgency?.name || platformBranding.value?.organization_name || '';
  });

  // Optional agency title suffix (e.g. "Human Resources"). Empty by default — nav shows tenant name only.
  const peopleOpsTerm = computed(() => {
    // For super admins, selected org terminology first (agency switcher), then platform
    if (isSuperAdmin.value) {
      if (agencyStore.currentAgency?.terminology_settings) {
        try {
          const terminology =
            typeof agencyStore.currentAgency.terminology_settings === 'string'
              ? JSON.parse(agencyStore.currentAgency.terminology_settings)
              : agencyStore.currentAgency.terminology_settings;
          if (terminology?.peopleOpsTerm && String(terminology.peopleOpsTerm).trim()) {
            return String(terminology.peopleOpsTerm).trim();
          }
        } catch {
          /* ignore */
        }
      }
      if (platformBranding.value?.people_ops_term && platformBranding.value.people_ops_term.trim()) {
        return platformBranding.value.people_ops_term.trim();
      }
      return '';
    }
    
    // For login page (not authenticated), use platform branding
    if (!authStore.isAuthenticated) {
      if (platformBranding.value?.people_ops_term && platformBranding.value.people_ops_term.trim()) {
        return platformBranding.value.people_ops_term.trim();
      }
      return '';
    }
    
    // For regular users/admins, check agency terminology first, then platform branding
    if (agencyStore.currentAgency?.terminology_settings) {
      const terminology = typeof agencyStore.currentAgency.terminology_settings === 'string'
        ? JSON.parse(agencyStore.currentAgency.terminology_settings)
        : agencyStore.currentAgency.terminology_settings;
      
      if (terminology.peopleOpsTerm && terminology.peopleOpsTerm.trim()) {
        return terminology.peopleOpsTerm.trim();
      }
    }
    
    // Fallback to platform branding
    if (platformBranding.value?.people_ops_term && platformBranding.value.people_ops_term.trim()) {
      return platformBranding.value.people_ops_term.trim();
    }
    
    return '';
  });

  // Navigation title: tenant name, optionally with an agency/platform title suffix
  const navigationTitle = computed(() => {
    try {
      const name = displayName.value || platformBranding.value?.organization_name || '';
      const term = (peopleOpsTerm.value || '').trim();
      if (!name) {
        return term;
      }
      return term ? `${name} ${term}`.trim() : name.trim();
    } catch (error) {
      console.error('Error computing navigation title:', error);
      return displayName.value || (peopleOpsTerm.value || '').trim() || '';
    }
  });

  // Get notification icon URL for a specific notification type
  // Priority: Agency-level icon > Platform-level icon > null (fallback to emoji)
  const getNotificationIconUrl = (notificationType, agencyId = null) => {
    const iconFieldBaseMap = {
      status_expired: 'status_expired_icon',
      temp_password_expired: 'temp_password_expired_icon',
      task_overdue: 'task_overdue_icon',
      onboarding_completed: 'onboarding_completed_icon',
      invitation_expired: 'invitation_expired_icon',
      first_login: 'first_login_icon',
      first_login_pending: 'first_login_pending_icon',
      password_changed: 'password_changed_icon',
      // Ticketing / school staff help desk
      support_ticket_created: 'support_ticket_created_icon'
    };

    const base = iconFieldBaseMap[notificationType];
    if (!base) return null;

    const iconPathField = `${base}_path`;
    const iconIdField = `${base}_id`;

    const resolveFromOrg = (org) => {
      if (!org) return null;
      if (org?.[iconPathField]) return toUploadsUrl(org[iconPathField]);
      if (org?.[iconIdField]) {
        const url = iconUrlById(org[iconIdField]);
        if (url) return url;
        // Best-effort: fetch icon path lazily so the UI can re-render with the icon.
        prefetchIconIds([org[iconIdField]]).catch(() => {});
      }
      return null;
    };

    // Priority 1: Agency-level icon (if agency is specified)
    if (agencyId !== null) {
      const agency = resolveAgencyByIdLocal(agencyId);
      const url = resolveFromOrg(resolveIconSourceOrganization(agency));
      if (url) return url;
    }

    // Priority 2: Platform-level icon
    return resolveFromOrg(platformBranding.value);
  };

  /**
   * Dashboard/school icon helpers accept org as undefined | null | object | numeric id.
   * Numeric ids must resolve to a full agency row so *_icon_path fields work (Dashboard passes currentAgencyId).
   */
  const resolveOrganizationParamForIcons = (organization) => {
    if (organization === undefined) return undefined;
    if (organization === null) return null;
    if (typeof organization === 'object') return organization;
    if (typeof organization === 'number') {
      const id = Number(organization);
      if (!Number.isFinite(id) || id <= 0) return undefined;
      const cur = agencyStore.currentAgency;
      if (cur && Number(cur.id || 0) === id) return cur;
      const userList = agencyStore.userAgencies;
      if (Array.isArray(userList)) {
        const found = userList.find((a) => Number(a?.id || 0) === id);
        if (found) return found;
      }
      const all = agencyStore.agencies;
      if (Array.isArray(all)) {
        const found = all.find((a) => Number(a?.id || 0) === id);
        if (found) return found;
      }
      return undefined;
    }
    return organization;
  };

  const parseThemeSettingsObject = (org) => {
    const raw = org?.theme_settings ?? org?.themeSettings;
    if (!raw) return {};
    if (typeof raw === 'object') return raw || {};
    try {
      return JSON.parse(raw) || {};
    } catch {
      return {};
    }
  };

  const resolveAgencyByIdLocal = (agencyId) => {
    const id = Number(agencyId);
    if (!Number.isFinite(id) || id <= 0) return null;
    const cur = agencyStore.currentAgency;
    if (cur && Number(cur.id || 0) === id) return cur;
    const all = Array.isArray(agencyStore.agencies) ? agencyStore.agencies : [];
    const fromAll = all.find((a) => Number(a?.id || 0) === id);
    if (fromAll) return fromAll;
    const mine = Array.isArray(agencyStore.userAgencies) ? agencyStore.userAgencies : [];
    return mine.find((a) => Number(a?.id || 0) === id) || null;
  };

  const resolveIconSourceOrganization = (org) => {
    if (!org || typeof org !== 'object') return org;
    const orgType = String(org.organization_type || org.organizationType || 'agency').toLowerCase();
    const isChildOrg = ['school', 'program', 'learning', 'clinical', 'affiliation', 'clubwebapp'].includes(orgType);
    if (!isChildOrg) return org;
    const themeSettings = parseThemeSettingsObject(org);
    const useAffiliatedAgencyIcons = themeSettings.useAffiliatedAgencyIcons !== false;
    if (!useAffiliatedAgencyIcons) return org;
    const parentId = Number(
      org.affiliated_agency_id ??
      org.affiliatedAgencyId ??
      org.agency_id ??
      org.agencyId ??
      0
    );
    if (!Number.isFinite(parentId) || parentId <= 0 || parentId === Number(org.id || 0)) return org;
    const parent = resolveAgencyByIdLocal(parentId);
    return parent || org;
  };

  // Keep icon scope aligned with the route/host branding, even while a stale
  // tenant remains in localStorage. Prefer hydrated rows over membership summaries.
  const dashboardIconOrganization = computed(() => {
    const slug = settingsTenantPickerBrandingActive.value ? '' : normalizePortalKey(activeWorkspaceSlug.value);
    const rows = [agencyStore.currentAgency, ...(agencyStore.agencies || []), ...(agencyStore.userAgencies || [])];
    const match = slug ? rows.find((org) => agencyPortalKey(org) === slug) : agencyStore.currentAgency;
    if (!match) return null;
    const full = (agencyStore.agencies || []).find((org) => Number(org.id) === Number(match.id));
    return { ...match, ...full };
  });

  const dashboardIconEditingTarget = computed(() => {
    if (dashboardIconOrganization.value) return dashboardIconOrganization.value;
    // A tenant theme still loading must never turn an edit into a platform write.
    if (activeWorkspaceSlug.value || !platformBranding.value?.id) return null;
    return { id: null, name: platformBranding.value.organization_name || 'Plot Twist HQ', isPlatform: true };
  });
  const getDashboardIconOverrideId = (surface, key, organization = undefined) => {
    const org = organization === undefined ? dashboardIconOrganization.value : resolveOrganizationParamForIcons(organization);
    if (org) return parseThemeSettingsObject(org)?.dashboardIconOverrides?.[surface]?.[key] || null;
    const raw = platformBranding.value?.dashboard_icon_overrides;
    try {
      const overrides = typeof raw === 'string' ? JSON.parse(raw) : raw;
      return overrides?.[surface]?.[key] || null;
    } catch { return null; }
  };
  const getDashboardIconOverrideUrl = (surface, key, organization = undefined) => {
    const id = getDashboardIconOverrideId(surface, key, organization);
    return id ? iconUrlById(id) : null;
  };

  // Get icon URL for a specific "My Dashboard" card
  // Priority: org-level icon > platform-level icon > null
  // organization param is tri-state:
  // - undefined: use agencyStore.currentAgency
  // - null: force platform branding (ignore currentAgency)
  // - object: use that org as override
  // - number: resolve agency row by id (same icons as event portal + rail)
  const getDashboardCardIconUrl = (cardId, organization = undefined) => {
    const iconFieldMap = {
      checklist: 'my_dashboard_checklist_icon_path',
      momentum_list: 'my_dashboard_momentum_list_icon_path',
      training: 'my_dashboard_training_icon_path',
      documents: 'my_dashboard_documents_icon_path',
      my: 'my_dashboard_my_account_icon_path',
      my_schedule: 'my_dashboard_my_schedule_icon_path',
      clients: 'my_dashboard_clients_icon_path',
      on_demand_training: 'my_dashboard_on_demand_training_icon_path',
      payroll: 'my_dashboard_payroll_icon_path',
      submit: 'my_dashboard_submit_icon_path',
      communications: 'my_dashboard_communications_icon_path',
      chats: 'my_dashboard_chats_icon_path',
      contacts: 'my_dashboard_contacts_icon_path',
      staff: 'my_dashboard_staff_icon_path',
      notifications: 'my_dashboard_notifications_icon_path',
      supervision: 'my_dashboard_supervision_icon_path',
      clinical_note_generator: 'my_dashboard_clinical_note_generator_icon_path',
      tools_aids: 'my_dashboard_clinical_note_generator_icon_path',
      momentum_stickies: 'my_dashboard_momentum_stickies_icon_path',
      challenges: 'my_dashboard_training_icon_path',
      social_feeds: 'my_dashboard_communications_icon_path'
    };

    const field = iconFieldMap[cardId];
    if (!field) return null;

    const idField = field.replace(/_icon_path$/, '_icon_id');
    const orgParam = resolveOrganizationParamForIcons(organization);
    const orgBase = orgParam === undefined ? dashboardIconOrganization.value : orgParam;
    const org = resolveIconSourceOrganization(orgBase);
    if (org?.[field]) return toUploadsUrl(org[field]);
    if (org?.[idField]) {
      const url = iconUrlById(org[idField]);
      if (url) return url;
    }
    if (organization === undefined && !org?.[idField]) {
      const path = _dashboardIconsBySlug[normalizePortalKey(activeWorkspaceSlug.value)]?.[field];
      if (path) return toUploadsUrl(path);
    }
    if (platformBranding.value?.[field]) return toUploadsUrl(platformBranding.value[field]);
    if (platformBranding.value?.[idField]) {
      const url = iconUrlById(platformBranding.value[idField]);
      if (url) return url;
    }
    // momentum_list falls back to checklist when no dedicated icon set
    if (cardId === 'momentum_list') {
      return getDashboardCardIconUrl('checklist', organization);
    }
    if (cardId === 'clinical_note_generator' && isMentalHealthPractice(orgBase)) return AURICWELL_MARK_URL;
    return null;
  };

  // Get icon URL for a specific School Portal home card
  // Priority: agency override > platform default > null
  // organization param follows the same tri-state convention as getDashboardCardIconUrl
  const getSchoolPortalCardIconUrl = (cardId, organization = undefined) => {
    const iconFieldMap = {
      providers: 'school_portal_providers_icon_path',
      days: 'school_portal_days_icon_path',
      roster: 'school_portal_roster_icon_path',
      skills_groups: 'school_portal_skills_groups_icon_path',
      contact_admin: 'school_portal_contact_admin_icon_path',
      school_staff: 'school_portal_school_staff_icon_path',
      faq: 'school_portal_faq_icon_path',
      parent_qr: 'school_portal_parent_qr_icon_path',
      parent_sign: 'school_portal_parent_sign_icon_path',
      upload_packet: 'school_portal_upload_packet_icon_path',
      public_documents: 'school_portal_public_documents_icon_path',
      announcements: 'school_portal_announcements_icon_path',
      messages: 'school_portal_messages_icon_path',
      events: 'school_portal_events_icon_path',
      digital_forms: 'school_portal_digital_forms_icon_path',
      calendar: 'school_portal_calendar_icon_path'
    };
    const field = iconFieldMap[cardId];
    if (!field) return null;
    const idField = field.replace(/_icon_path$/, '_icon_id');

    const orgParam = resolveOrganizationParamForIcons(organization);
    const orgBase = orgParam === undefined ? agencyStore.currentAgency : orgParam;
    const org = resolveIconSourceOrganization(orgBase);
    if (org?.[field]) return toUploadsUrl(org[field]);
    if (org?.[idField]) {
      const url = iconUrlById(org[idField]);
      if (url) return url;
    }
    if (platformBranding.value?.[field]) return toUploadsUrl(platformBranding.value[field]);
    if (platformBranding.value?.[idField]) {
      const url = iconUrlById(platformBranding.value[idField]);
      if (url) return url;
    }
    // Messages card: fall back to chats icon (same as My Dashboard Communications/Chats cards)
    if (cardId === 'messages') {
      return getDashboardCardIconUrl('chats', organization);
    }
    return null;
  };

  // Admin dashboard quick-actions
  const getAdminQuickActionIconUrl = (actionKey, agencyOverride = null) => {
    const iconFieldMap = {
      progress_dashboard: 'progress_dashboard_icon_path',
      manage_clients: 'manage_clients_icon_path',
      manage_agencies: 'manage_agencies_icon_path',
      // Reuse the "My Dashboard" icon for Note Workspace / Tools & Aids quick action.
      clinical_note_generator: 'my_dashboard_clinical_note_generator_icon_path',
      tools_aids: 'my_dashboard_clinical_note_generator_icon_path',
      school_overview: 'school_overview_icon_path',
      program_overview: 'program_overview_icon_path',
      manage_modules: 'manage_modules_icon_path',
      manage_documents: 'manage_documents_icon_path',
      manage_users: 'manage_users_icon_path',
      external_calendar_audit: 'external_calendar_audit_icon_path',
      skill_builders_availability: 'skill_builders_availability_icon_path',
      provider_availability_dashboard: 'provider_availability_dashboard_icon_path',
      executive_report: 'executive_report_icon_path',
      admin_dashboard: 'company_profile_icon_path',
      dashboard_notifications: 'dashboard_notifications_icon_path',
      dashboard_communications: 'dashboard_communications_icon_path',
      dashboard_chats: 'dashboard_chats_icon_path',
      dashboard_payroll: 'dashboard_payroll_icon_path',
      dashboard_billing: 'dashboard_billing_icon_path',
      platform_settings: 'platform_settings_icon_path',
      view_all_progress: 'view_all_progress_icon_path',
      settings: 'settings_icon_path',
      schedule: 'my_dashboard_my_schedule_icon_path',
      intake_links: 'intake_links_icon_path',
      audit_center: 'audit_center_icon_path',
      marketing_social: 'marketing_social_icon_path',
      presence: 'presence_icon_path',
      beta_feedback: 'beta_feedback_icon_path'
    };
    const field = iconFieldMap[actionKey];
    if (!field) return null;
    const idField = field.replace(/_icon_path$/, '_icon_id');

    const org = resolveIconSourceOrganization(agencyOverride || dashboardIconOrganization.value);
    if (org?.[field]) return toUploadsUrl(org[field]);
    if (org?.[idField]) {
      const url = iconUrlById(org[idField]);
      if (url) return url;
    }
    if (platformBranding.value?.[field]) return toUploadsUrl(platformBranding.value[field]);
    if (platformBranding.value?.[idField]) {
      const url = iconUrlById(platformBranding.value[idField]);
      if (url) return url;
    }
    if (actionKey === 'clinical_note_generator' && isMentalHealthPractice(agencyOverride || dashboardIconOrganization.value)) return AURICWELL_MARK_URL;
    return null;
  };

  // Club quick action icons (Add Member, Add Season, Settings) - customizable per club
  const getClubQuickActionIconUrl = (actionKey, agencyOverride = null) => {
    const iconFieldMap = {
      add_member: 'club_add_member_icon_path',
      add_season: 'club_add_season_icon_path',
      settings: 'club_settings_icon_path'
    };
    const field = iconFieldMap[actionKey];
    if (!field) return null;
    const idField = field.replace(/_icon_path$/, '_icon_id');

    const org = resolveIconSourceOrganization(agencyOverride || agencyStore.currentAgency);
    if (org?.[field]) return toUploadsUrl(org[field]);
    if (org?.[idField]) {
      const url = iconUrlById(org[idField]);
      if (url) return url;
    }
    return null;
  };

  /**
   * Master organization icon for a specific org (nav/favicon style — prefers icon over wide logo).
   * organization param follows the same tri-state convention as getDashboardCardIconUrl.
   */
  const getOrganizationChromeIconUrl = (organization = undefined) => {
    const orgParam = resolveOrganizationParamForIcons(organization);
    const orgBase = orgParam === undefined ? agencyStore.currentAgency : orgParam;
    if (!orgBase) return null;
    const org = resolveIconSourceOrganization(orgBase);
    if (org?.icon_file_path) {
      return toUploadsUrl(org.icon_file_path);
    }
    const iconId = org?.icon_id ?? org?.iconId;
    if (iconId) {
      const url = iconUrlById(iconId);
      if (url) return url;
      prefetchIconIds([iconId]).catch(() => {});
    }
    const logoPath = org?.logo_path ?? org?.logoPath;
    if (logoPath) return toUploadsUrl(logoPath);
    const logoUrlRaw = org?.logo_url ?? org?.logoUrl;
    if (logoUrlRaw) {
      const s = String(logoUrlRaw).trim();
      if (s.startsWith('http://') || s.startsWith('https://')) return s;
      const apiBase = getBackendBaseUrl();
      return `${apiBase}${s.startsWith('/') ? '' : '/'}${s}`;
    }
    return null;
  };

  /**
   * School / child-org icon without walking up to affiliated agency branding.
   * Use for booked school visits where the school's own logo should show.
   */
  const getOrganizationOwnIconUrl = (organization) => {
    const orgParam = resolveOrganizationParamForIcons(organization);
    if (!orgParam || typeof orgParam !== 'object') return null;
    const org = orgParam;
    if (org?.icon_file_path) {
      return toUploadsUrl(org.icon_file_path);
    }
    const iconId = org?.icon_id ?? org?.iconId;
    if (iconId) {
      const url = iconUrlById(iconId);
      if (url) return url;
      prefetchIconIds([iconId]).catch(() => {});
    }
    const logoPath = org?.logo_path ?? org?.logoPath;
    if (logoPath) return toUploadsUrl(logoPath);
    const logoUrlRaw = org?.logo_url ?? org?.logoUrl;
    if (logoUrlRaw) {
      const s = String(logoUrlRaw).trim();
      if (s.startsWith('http://') || s.startsWith('https://')) return s;
      const apiBase = getBackendBaseUrl();
      return `${apiBase}${s.startsWith('/') ? '' : '/'}${s}`;
    }
    return null;
  };

  return {
    userRole,
    isSuperAdmin,
    isAgencyAdmin,
    brandingMode,
    showPoweredBy,
    primaryColor,
    secondaryColor,
    accentColor,
    useExtendedBrandingColors,
    primaryHover,
    backgroundColor,
    secondaryBackground,
    dividerColor,
    successColor,
    dataNumbersColor,
    textPrimaryColor,
    textSecondaryColor,
    textMutedColor,
    logoUrl,
    displayLogoUrl,
    displayChromeIconUrl,
    displayPlatformLoadIconUrl,
    displayPlatformFullscreenLoadIconUrl,
    plotTwistCoLogoUrl,
    agencyName,
    displayName,
    peopleOpsTerm,
    navigationTitle,
    betaFeedbackEnabled,
    tagline,
    platformBranding,
    fetchPlatformBranding,
    prepareDashboardIcons,
    portalAgency,
    portalTheme,
    portalHostPortalUrl,
    activeWorkspaceSlug,
    themeSettings,
    loginBackground,
    fontFamily,
    fetchAgencyTheme,
    fetchPublicMarketingHubTheme,
    initializePortalTheme,
    applyTheme,
    syncDocumentThemeFromSelectedAgency,
    syncDocumentThemeFromPlatformBranding,
    setPortalThemeData,
    setPortalThemeFromLoginTheme,
    clearPortalTheme,
    clearPortalHostOverride,
    getNotificationIconUrl,
    getOrganizationChromeIconUrl,
    getOrganizationOwnIconUrl,
    dashboardIconOrganization,
    dashboardIconEditingTarget,
    getDashboardIconOverrideId,
    getDashboardIconOverrideUrl,
    getDashboardCardIconUrl,
    getSchoolPortalCardIconUrl,
    getAdminQuickActionIconUrl,
    getClubQuickActionIconUrl,
    // Icon-id resolution helpers (admin/support/super_admin only)
    prefetchIconIds,
    iconUrlById,
    iconFilePathById,
    iconFilePathCache,
    setPlatformBrandingFromResponse,
    // Route-scoped branding (set by router guard on every navigation)
    activeRouteSlug,
    setActiveRouteSlug,
    setSettingsTenantPickerBrandingActive
  };
});
