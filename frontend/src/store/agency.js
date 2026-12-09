import { defineStore } from 'pinia';
import { ref, computed, watch } from 'vue';
import { useAuthStore } from './auth';
import api from '../services/api';
import { beginOrganizationNavigation } from '../utils/organizationNavigation.js';
import { getCached, setCached, clearAdminApiCache } from '../utils/adminApiCache';
import {
  DEMO_WINDOW_AGENCY_KEY,
  getDemoWindowAgency,
  isDemoWindowSession
} from '../utils/demoWindowSession';
import { resolvePortalSlugFromPath } from '../utils/orgScopedPath.js';
import {
  namedMembership,
  readChosenOrganizationId,
  rememberChosenOrganization,
  resolveWorkingOrganization
} from '../utils/workingOrganization.js';

export const useAgencyStore = defineStore('agency', () => {
  const agencies = ref([]);
  const userAgencies = ref([]);
  const tracks = ref([]);
  const auth = useAuthStore();
  const membershipSession = () => JSON.stringify([auth.user?.id ?? null, auth.loginVisitId]);
  const membershipRequests = new Map();
  /** Deduplicate parallel GET /agencies (super_admin); avoids 3× 300KB+ responses on one screen load. */
  const allAgencyRequests = new Map();
  const safeJsonParse = (raw, fallback) => {
    try {
      return JSON.parse(raw);
    } catch {
      return fallback;
    }
  };
  const currentAgency = ref(
    isDemoWindowSession()
      ? (getDemoWindowAgency() || null)
      : safeJsonParse(localStorage.getItem('currentAgency') || 'null', null)
  );
  /**
   * platformMode: true when the super-admin explicitly chose "Platform" (no tenant scoping).
   * Prevents fetchUserAgencies from snapping currentAgency back to a default tenant.
   * Persisted in sessionStorage so it survives within-tab navigations but resets on new tab/reload
   * (which re-applies onMounted logic that resets super_admin to platform by default anyway).
   *
   * Invariant: never both platformMode and a selected currentAgency. A persisted tenant wins.
   */
  const platformMode = ref(
    (() => {
      const flagged = sessionStorage.getItem('__pt_platform_mode__') === '1';
      if (!flagged) return false;
      // Stale Platform flag + restored tenant → clear Platform so tenant chrome/theme win.
      if (currentAgency.value?.id) {
        try {
          sessionStorage.removeItem('__pt_platform_mode__');
        } catch {
          /* ignore */
        }
        return false;
      }
      return true;
    })()
  );

  /**
   * Bumped on every explicit tenant / Platform selection so BrandingProvider’s watch re-runs even when
   * the user returns to the same agency id (e.g. NLU → ITSCO → NLU). Vue skips the watcher when the
   * watched string is unchanged — without this, :root theme stops updating after a few clicks.
   */
  const brandingContextGeneration = ref(0);
  const bumpBrandingContextGeneration = () => {
    brandingContextGeneration.value += 1;
  };

  // --- hydrateAgencyById guards -------------------------------------------
  // hydrateAgencyById is driven by reactive watchers (BrandingProvider, agency
  // resolution, etc.). If any dependency flaps, naive re-entry hammers
  // GET /agencies/:id and — before the global circuit breaker — exhausted the
  // browser socket pool (net::ERR_INSUFFICIENT_RESOURCES), taking the whole app
  // down. Even with the breaker in place, an unguarded loop still floods the
  // console and pins the main thread (thousands of "Failed to hydrate agency"
  // logs) so the app never renders. These guards make repeated calls cheap and
  // idempotent:
  //   1. one in-flight request per id (dedup),
  //   2. a short negative cache so a failing / breaker-tripped id is not
  //      refetched every tick,
  //   3. no-op state writes when nothing actually changed, so we never feed an
  //      identity-based watcher a fresh object and spin the loop faster,
  //   4. rate-limited error logging.
  const _hydrateInflight = new Map();   // id -> Promise
  const _hydrateFailUntil = new Map();  // id -> timestamp (skip refetch until)
  const HYDRATE_FAIL_COOLDOWN_MS = 10000;
  let _hydrateLastLogAt = 0;

  const _shallowAgencyEqual = (a, b) => {
    if (a === b) return true;
    if (!a || !b) return false;
    const ka = Object.keys(a);
    const kb = Object.keys(b);
    if (ka.length !== kb.length) return false;
    for (const k of ka) {
      if (a[k] !== b[k]) return false;
    }
    return true;
  };

  const _applyHydrated = (full) => {
    const mergeOrPush = (arrRef, allowPush) => {
      const arr = Array.isArray(arrRef.value) ? arrRef.value.slice() : [];
      const idx = arr.findIndex((a) => Number(a?.id) === Number(full.id));
      if (idx >= 0) {
        const merged = { ...arr[idx], ...full };
        // Idempotent: skip the reassignment when nothing changed.
        if (_shallowAgencyEqual(arr[idx], merged)) return;
        arr[idx] = merged;
      } else if (allowPush) {
        arr.push(full);
      } else {
        return; // user scope: only merge, never add unrelated orgs
      }
      arrRef.value = arr;
    };
    // Catalog list: always attach so UIs can resolve names by id (e.g. schedule "Agencies shown" chips).
    mergeOrPush(agencies, true);
    // User scope: only merge; do not add unrelated orgs to "my memberships".
    mergeOrPush(userAgencies, false);
    if (Number(currentAgency.value?.id) === Number(full.id)) {
      const merged = { ...currentAgency.value, ...full };
      // Idempotent: only reassign (new object identity + localStorage write) when
      // the merged result actually differs. Prevents object-identity churn from
      // re-triggering any watcher that observes currentAgency by reference.
      if (!_shallowAgencyEqual(currentAgency.value, merged)) {
        currentAgency.value = merged;
        localStorage.setItem('currentAgency', JSON.stringify(merged));
      }
    }
  };

  const hydrateAgencyById = async (agencyId) => {
    const id = Number(agencyId);
    if (!Number.isInteger(id) || id < 1) return null;
    const url = `/agencies/${id}`;
    const session = membershipSession();
    const key = JSON.stringify([session, id]);
    const cached = getCached(url, { session });
    if (cached) {
      _applyHydrated(cached);
      return cached;
    }

    // Skip refetch while a recent failure (incl. circuit-breaker trip) is cooling down.
    if (Date.now() < (_hydrateFailUntil.get(key) || 0)) return null;

    // Deduplicate concurrent / rapid repeat calls for the same id.
    const existing = _hydrateInflight.get(key);
    if (existing) return existing;

    const promise = (async () => {
      try {
        const res = await api.get(url, { headers: { 'X-Agency-Id': String(id) }, skipGlobalLoading: true });
        const full = res.data;
        if (membershipSession() !== session || Number(full?.id) !== id) return null;
        _applyHydrated(full);
        setCached(url, { session }, full);
        _hydrateFailUntil.delete(key);
        return full;
      } catch (e) {
        _hydrateFailUntil.set(key, Date.now() + HYDRATE_FAIL_COOLDOWN_MS);
        const now = Date.now();
        if (now - _hydrateLastLogAt > 2000) {
          _hydrateLastLogAt = now;
          console.error('Failed to hydrate agency:', e);
        }
        return null;
      } finally {
        _hydrateInflight.delete(key);
      }
    })();
    _hydrateInflight.set(key, promise);
    return promise;
  };

  const setCurrentAgency = (agency) => {
    const prevAgencyId = currentAgency.value?.id != null ? Number(currentAgency.value.id) : null;
    const nextAgencyId = agency?.id != null ? Number(agency.id) : null;
    const agencyChanged = prevAgencyId !== nextAgencyId;
    currentAgency.value = agency;
    if (isDemoWindowSession()) {
      try {
        if (agency) sessionStorage.setItem(DEMO_WINDOW_AGENCY_KEY, JSON.stringify(agency));
        else sessionStorage.removeItem(DEMO_WINDOW_AGENCY_KEY);
      } catch {
        // ignore
      }
    } else {
      localStorage.setItem('currentAgency', JSON.stringify(agency));
    }
    if (agencyChanged) {
      bumpBrandingContextGeneration();
    }
    if (agency?.id) {
      // Switching to a specific tenant clears explicit platform mode.
      platformMode.value = false;
      if (!isDemoWindowSession()) {
        sessionStorage.removeItem('__pt_platform_mode__');
      }
      hydrateAgencyById(agency.id);
      // Refresh the signed-in person's role and capabilities when switching companies.
      // On initial boot hydration (null -> agencyId), skip a duplicate /users/me if
      // verifyStartupSession / login just verified the user within the last 15 seconds.
      if (agencyChanged) {
        const switchingCompanies = Boolean(prevAgencyId && nextAgencyId && prevAgencyId !== nextAgencyId);
        import('./auth').then(({ useAuthStore }) => {
          const authStore = useAuthStore();
          if (switchingCompanies || !authStore.isRecentlyVerified?.()) {
            return authStore.refreshUser();
          }
          return null;
        }).catch(() => {});
      }
    }
  };

  /** Explicitly enter platform mode (super-admin only). Clears currentAgency and prevents snap-back. */
  const setPlatformMode = () => {
    platformMode.value = true;
    sessionStorage.setItem('__pt_platform_mode__', '1');
    currentAgency.value = null;
    if (!isDemoWindowSession()) {
      localStorage.setItem('currentAgency', JSON.stringify(null));
    }
    bumpBrandingContextGeneration();
  };

  const fetchAgencies = async (userId = null) => {
    const session = membershipSession();
    try {
      // If userId is provided, fetch user's assigned agencies
      if (userId) {
        const url = `/users/${userId}/agencies`;
        const response = await api.get(url, { skipGlobalLoading: true });

        if (membershipSession() !== session || Number(auth.user?.id) !== Number(userId)) return;
        userAgencies.value = response.data;
        if (auth.user?.role !== 'super_admin') agencies.value = response.data;

        // Set default agency if none selected and user has agencies
        if (!currentAgency.value && userAgencies.value.length > 0) {
          const preferred = resolveWorkingOrganization({
            memberships: userAgencies.value,
            chosenOrganizationId: readChosenOrganizationId(signedInUserId()),
            routeSlug: workingSlug()
          });
          if (preferred) setCurrentAgency(preferred);
        }
      } else {
        if (!allAgencyRequests.has(session)) {
          const pending = (async () => {
            const url = '/agencies';
            const cached = getCached(url, { session });
            const response = cached ? { data: cached } : await api.get(url, { skipGlobalLoading: true });
            if (membershipSession() !== session) return [];
            agencies.value = response.data;
            if (!cached) setCached(url, { session }, response.data);

            try {
              const { useAuthStore } = await import('./auth');
              const authStore = useAuthStore();
              if (membershipSession() !== session) return [];
              const role = String(authStore.user?.role || '').toLowerCase();
              if (role && role !== 'super_admin') {
                userAgencies.value = response.data;
                if (!currentAgency.value && !platformMode.value && userAgencies.value.length > 0) {
                  const preferred = resolveWorkingOrganization({
                    memberships: userAgencies.value,
                    chosenOrganizationId: readChosenOrganizationId(signedInUserId()),
                    routeSlug: workingSlug()
                  });
                  if (preferred) setCurrentAgency(preferred);
                }
              }
            } catch {
              // ignore; best-effort
            }
            return response.data;
          })();
          allAgencyRequests.set(session, pending);
        }
        try {
          await allAgencyRequests.get(session);
        } finally {
          allAgencyRequests.delete(session);
        }
      }

      // If a current agency is already persisted, ensure we hydrate it so downstream UI
      // (dashboard card icons, theme settings, etc.) gets the full shape.
      if (currentAgency.value?.id) {
        hydrateAgencyById(currentAgency.value.id);
      }
    } catch (error) {
      console.error('Failed to fetch agencies:', error);
    }
  };

  const signedInUserId = () => {
    try {
      const id = Number(JSON.parse(localStorage.getItem('user') || 'null')?.id);
      return Number.isFinite(id) && id > 0 ? id : null;
    } catch {
      return null;
    }
  };

  // The URL in window.location can still be the outgoing URL while a guard is running.
  // Membership refresh, login and explicit selection all resolve against this same intent.
  const navigationSlug = ref(null);
  const workingSlug = () => navigationSlug.value ?? resolvePortalSlugFromPath(
    typeof window === 'undefined' ? '' : window.location.pathname);
  const routeOrganization = computed(() => namedMembership(userAgencies.value, navigationSlug.value));
  const setNavigationSlug = slug => { navigationSlug.value = String(slug || ''); };

  /** Explicit organization change. Save this as the default for later unscoped entry. */
  const chooseOrganization = (agency) => {
    beginOrganizationNavigation();
    setNavigationSlug(agency?.slug || agency?.portal_url);
    setCurrentAgency(agency);
    if (agency?.id) rememberChosenOrganization(signedInUserId(), agency.id);
  };

  const syncCurrentAgencyForUser = (list, roleNorm) => {
    const arr = Array.isArray(list) ? list : [];
    if (roleNorm === 'super_admin' || platformMode.value) return;
    if (!arr.length) {
      currentAgency.value = null;
      localStorage.setItem('currentAgency', JSON.stringify(null));
      return;
    }
    const userId = signedInUserId();
    const next = resolveWorkingOrganization({
      memberships: arr,
      chosenOrganizationId: readChosenOrganizationId(userId),
      currentOrganization: currentAgency.value,
      routeSlug: workingSlug(),
      role: roleNorm
    });
    if (!next) return;
    // Only the person's own switch is saved (chooseOrganization). A system pick
    // like this one is not a choice, so it must not be stored as one.
    if (Number(next.id) !== Number(currentAgency.value?.id || 0)) setCurrentAgency(next);
  };

  /** Hydrate from login payload so post-login UI can skip a /users/me/agencies round-trip. */
  const applyLoginAgencies = (list) => {
    const session = membershipSession();
    const agencyList = Array.isArray(list) ? list : [];
    userAgencies.value = agencyList;
    let roleNorm = '';
    try {
      // Dynamic import kept sync-unsafe; role from localStorage is set by auth.setAuth before login returns.
      roleNorm = String((JSON.parse(localStorage.getItem('user') || 'null') || {})?.role || '').toLowerCase();
    } catch {
      roleNorm = '';
    }
    // Super-admin brand switcher still needs the full /agencies catalog; don't overwrite that with membership rows.
    if (roleNorm !== 'super_admin') {
      agencies.value = agencyList;
    }
    import('../utils/loginRedirect')
      .then(({ storeUserAgencies }) => {
        if (session === membershipSession()) storeUserAgencies(agencyList);
      })
      .catch(() => {});
    syncCurrentAgencyForUser(agencyList, roleNorm);
    if (currentAgency.value?.id) {
      hydrateAgencyById(currentAgency.value.id);
    }
    return agencyList;
  };

  let lastFetchedMembershipsSession = null;
  let lastFetchedMembershipsAt = 0;

  const fetchUserAgencies = async (options = {}) => {
    const force = options === true || options?.force === true;
    const session = membershipSession();
    if (!force && membershipRequests.has(session)) return membershipRequests.get(session);
    if (
      !force &&
      session === lastFetchedMembershipsSession &&
      Array.isArray(userAgencies.value) &&
      userAgencies.value.length > 0 &&
      (Date.now() - lastFetchedMembershipsAt) < 10000
    ) {
      return userAgencies.value;
    }
    const pending = (async () => {
      try {
        const authStore = auth;
        const roleNorm = String(authStore.user?.role || '').toLowerCase();

        // For approved employees, use agencyIds from the user object
        if (authStore.user?.type === 'approved_employee' && authStore.user?.agencyIds) {
          // Fetch agency details for each agency ID
          const agencyPromises = authStore.user.agencyIds.map(async (agencyId) => {
            try {
              const response = await api.get(`/agencies/${agencyId}`, { headers: { 'X-Agency-Id': String(agencyId) }, skipGlobalLoading: true, timeout: 15000 });
              return response.data;
            } catch (err) {
              console.error(`Failed to fetch agency ${agencyId}:`, err);
              return null;
            }
          });

          const agencyList = (await Promise.all(agencyPromises)).filter(a => a !== null);
          if (membershipSession() !== session) return [];
          userAgencies.value = agencyList;
          // Super-admin brand switcher needs the full /agencies catalog — never overwrite with memberships.
          if (roleNorm !== 'super_admin') {
            agencies.value = agencyList;
          }

          // Store agencies in localStorage for login redirect after logout
          const { storeUserAgencies } = await import('../utils/loginRedirect');
          if (membershipSession() !== session) return [];
          storeUserAgencies(agencyList);
          syncCurrentAgencyForUser(userAgencies.value, roleNorm);

          return agencyList;
        } else {
          // Regular users - use the API endpoint
          const response = await api.get('/users/me/agencies', { skipGlobalLoading: true, timeout: 15000 });
          if (membershipSession() !== session) return [];
          userAgencies.value = response.data;
          lastFetchedMembershipsSession = session;
          lastFetchedMembershipsAt = Date.now();
          // Super-admin brand switcher needs the full /agencies catalog — never overwrite with memberships.
          if (roleNorm !== 'super_admin') {
            agencies.value = response.data;
          }

          // Store agencies in localStorage for login redirect after logout
          const { storeUserAgencies } = await import('../utils/loginRedirect');
          if (membershipSession() !== session) return [];
          storeUserAgencies(response.data);
          syncCurrentAgencyForUser(userAgencies.value, roleNorm);

          // If a current agency is already persisted, ensure we hydrate it so downstream UI
          // (dashboard card icons, theme settings, etc.) gets the full shape.
          if (currentAgency.value?.id) {
            hydrateAgencyById(currentAgency.value.id);
          }

          return response.data;
        }
      } catch (error) {
        console.error('Failed to fetch user agencies:', error);
        return [];
      }
    })();
    membershipRequests.set(session, pending);
    try {
      return await pending;
    } finally {
      membershipRequests.delete(session);
    }
  };

  const fetchTracks = async (agencyId = null) => {
    try {
      const params = agencyId ? { agencyId } : {};
      // Support both endpoints for backward compatibility
      const response = await api.get('/training-focuses', { params, skipGlobalLoading: true });
      tracks.value = response.data;
    } catch (error) {
      console.error('Failed to fetch training focuses:', error);
    }
  };

  const getAgencyTracks = computed(() => {
    if (!currentAgency.value) return [];
    return tracks.value.filter(t => t.agency_id === currentAgency.value.id);
  });

  const userAgencyCount = computed(() => {
    return Array.isArray(userAgencies.value) ? userAgencies.value.length : 0;
  });

  /** True if user is associated with exactly one tenant (no dropdown/switcher should be shown). */
  const hasSingleTenantAssociation = computed(() => {
    return userAgencyCount.value === 1 && !platformMode.value;
  });

  /** Whether to show tenant/branding dropdown or agency switcher in header (hide for single-tenant users). */
  const shouldShowTenantDropdown = computed(() => {
    return userAgencyCount.value > 1 || platformMode.value || (userAgencies.value || []).some(a => a?.isMultiTenant || false);
  });

  const superviseePortalSlugs = ref([]);
  let superviseePortalSlugsFetched = false;
  let superviseePortalSlugsUserId = null;
  const fetchSuperviseePortalSlugs = async () => {
    const { useAuthStore } = await import('./auth');
    const { isSupervisor } = await import('../utils/helpers');
    const authStore = useAuthStore();
    const session = membershipSession();
    const currentUserId = authStore.user?.id ?? null;
    if (currentUserId !== superviseePortalSlugsUserId) {
      superviseePortalSlugsFetched = false;
      superviseePortalSlugsUserId = currentUserId;
      superviseePortalSlugs.value = [];
    }
    if (superviseePortalSlugsFetched) return;
    try {
      const isProviderPlus = String(authStore.user?.role || '').toLowerCase() === 'provider_plus';
      if (!authStore.user || (!isSupervisor(authStore.user) && !isProviderPlus)) {
        superviseePortalSlugsFetched = true;
        return;
      }
      const response = await api.get('/users/me/supervisee-portal-slugs', { skipGlobalLoading: true });
      if (membershipSession() !== session) return;
      superviseePortalSlugs.value = Array.isArray(response.data?.slugs) ? response.data.slugs : [];
    } catch {
      if (membershipSession() === session) superviseePortalSlugs.value = [];
    } finally {
      if (membershipSession() === session) superviseePortalSlugsFetched = true;
    }
  };

  watch(() => auth.user?.id, (actor, previous) => {
    if (actor === previous) return;
    navigationSlug.value = null;
    agencies.value = [];
    userAgencies.value = [];
    superviseePortalSlugs.value = [];
    superviseePortalSlugsFetched = false;
    setCurrentAgency(null);
  }, { flush: 'sync' });

  return {
    agencies,
    userAgencies,
    tracks,
    currentAgency,
    platformMode,
    brandingContextGeneration,
    getAgencyTracks,
    setCurrentAgency,
    chooseOrganization,
    routeOrganization,
    setNavigationSlug,
    setPlatformMode,
    applyBrandingResponse(full) {
      if (!full?.id) return;
      clearAdminApiCache();
      _applyHydrated(full);
      setCached(`/agencies/${full.id}`, { session: membershipSession() }, full);
    },
    hydrateAgencyById,
    applyLoginAgencies,
    fetchAgencies,
    fetchUserAgencies,
    fetchTracks,
    superviseePortalSlugs,
    fetchSuperviseePortalSlugs,
    userAgencyCount,
    hasSingleTenantAssociation,
    shouldShowTenantDropdown
  };
});
