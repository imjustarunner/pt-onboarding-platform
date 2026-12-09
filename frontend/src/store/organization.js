import { defineStore } from 'pinia';
import { ref, computed } from 'vue';
import api from '../services/api';
import { useAuthStore } from './auth';
import { captureOrganizationNavigation } from '../utils/organizationNavigation.js';
import { isPortalShellOrgType } from '../utils/organizationTypes.js';

const normalizeSlug = (slug) => String(slug || '').trim().toLowerCase();

const readStoredUserAgencies = () => {
  if (typeof window === 'undefined') return [];
  try {
    const raw = JSON.parse(window.localStorage.getItem('userAgencies') || '[]');
    return Array.isArray(raw) ? raw : [];
  } catch {
    return [];
  }
};

const findStoredOrgBySlug = (slug) => {
  const target = normalizeSlug(slug);
  if (!target) return null;
  const agencies = readStoredUserAgencies();
  return agencies.find((org) => {
    const orgSlug = normalizeSlug(org?.slug);
    const portalUrl = normalizeSlug(org?.portal_url || org?.portalUrl);
    return orgSlug === target || portalUrl === target;
  }) || null;
};

const SLUG_CACHE_TTL_MS = 60000;
// After a slug lookup fails (e.g. 403 from an edge rate-block), don't refetch the
// same slug for this long — otherwise a reactive re-trigger loops on
// /agencies/slug/:slug and keeps the edge block alive.
const SLUG_FAIL_COOLDOWN_MS = 30000;

/**
 * Organization Store
 * Manages organization context (Agency, School, Program, Learning)
 * The "agencies" table conceptually represents all organization types
 */
export const useOrganizationStore = defineStore('organization', () => {
  const currentOrganization = ref(null);
  const organizationContext = ref(null);
  const loading = ref(false);
  const error = ref(null);

  const auth = useAuthStore();
  const inflight = new Map();
  const cache = new Map();
  const failUntil = new Map();
  let target = null;

  const _applyOrg = (org) => {
    currentOrganization.value = org;
    organizationContext.value = {
      id: org.id,
      name: org.name,
      slug: org.slug,
      organizationType: org.organization_type || org.organizationType || 'agency',
      logoUrl: org.logo_url,
      colorPalette: org.color_palette,
      themeSettings: org.theme_settings,
      portalUrl: org.portal_url
    };
  };

  /**
   * Fetch organization by slug.
   * Concurrent calls for the same slug share one in-flight request; results are
   * cached for SLUG_CACHE_TTL_MS to absorb rapid re-navigations.
   */
  const fetchBySlug = async (slug) => {
    const normalized = normalizeSlug(slug);
    const key = JSON.stringify([auth.user?.id, auth.loginVisitId, normalized]);
    if (target?.key !== key) target = { key };
    const request = target;
    const navigationIsCurrent = captureOrganizationNavigation(auth);
    const isCurrent = () => target === request && navigationIsCurrent();
    loading.value = false;
    error.value = null;
    if (!normalized) {
      error.value = 'Organization slug is required';
      return null;
    }

    const cached = cache.get(key);
    if (cached && Date.now() - cached.ts < SLUG_CACHE_TTL_MS) {
      _applyOrg(cached.org);
      return cached.org;
    }

    if (Date.now() < (failUntil.get(key) || 0)) {
      const fallback = findStoredOrgBySlug(normalized);
      if (fallback) _applyOrg(fallback);
      return fallback;
    }

    loading.value = true;
    try {
      // Share transport only. Each caller checks its own navigation after the await.
      if (!inflight.has(key)) {
        inflight.set(key, api.get(`/agencies/slug/${encodeURIComponent(normalized)}`, {
          skipGlobalLoading: true, timeout: 10000
        }).finally(() => inflight.delete(key)));
      }
      const { data: org } = await inflight.get(key);
      if (!isCurrent()) return null;
      if (!org || (!org.is_active && !isPortalShellOrgType(org))) {
        error.value = 'Organization not found or inactive';
        return null;
      }
      _applyOrg(org);
      cache.set(key, { org, ts: Date.now() });
      failUntil.delete(key);
      return org;
    } catch (err) {
      if (!isCurrent()) return null;
      failUntil.set(key, Date.now() + SLUG_FAIL_COOLDOWN_MS);
      const status = Number(err?.response?.status || 0);
      const fallback = findStoredOrgBySlug(normalized);
      if ((status === 401 || status === 403) && fallback) {
        _applyOrg(fallback);
        return fallback;
      }
      if (import.meta.env.DEV) console.error('Failed to fetch organization by slug:', err);
      error.value = err.response?.data?.error?.message || 'Failed to load organization';
      return null;
    } finally {
      if (target === request) loading.value = false;
    }
  };

  /**
   * Set current organization
   * @param {Object} organization - Organization object
   */
  const setCurrentOrganization = (organization) => {
    target = null;
    loading.value = false;
    error.value = null;
    if (organization) _applyOrg(organization);
    else {
      currentOrganization.value = null;
      organizationContext.value = null;
    }
  };

  /**
   * Clear organization context
   */
  const clearOrganization = () => setCurrentOrganization(null);

  /**
   * Check if current organization is a school
   */
  const isSchool = computed(() => {
    return organizationContext.value?.organizationType === 'school';
  });

  /**
   * Check if current organization is an agency
   */
  const isAgency = computed(() => {
    return organizationContext.value?.organizationType === 'agency';
  });

  /**
   * Check if current organization is a program
   */
  const isProgram = computed(() => {
    return organizationContext.value?.organizationType === 'program';
  });

  /**
   * Check if current organization is learning-focused
   */
  const isLearning = computed(() => {
    return organizationContext.value?.organizationType === 'learning';
  });

  return {
    currentOrganization,
    organizationContext,
    loading,
    error,
    isSchool,
    isAgency,
    isProgram,
    isLearning,
    fetchBySlug,
    setCurrentOrganization,
    clearOrganization
  };
});
