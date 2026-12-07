import api from './api';
import { beginOrganizationNavigation, captureOrganizationNavigation } from '../utils/organizationNavigation.js';
import { useAuthStore } from '../store/auth';
import { useBrandingStore } from '../store/branding';
import { appendBrandSwitchHandoff } from '../utils/brandSwitchUrl';
import { hasRememberedGoogleAccount } from '../utils/googleAccountMemory';
import { recordTenantVisit } from '../utils/tenantRecency';
import {
  isLocalWorkspaceHost, isSuperadminRole,
  tenantWorkspaceDestination, platformWorkspaceDestination
} from '../utils/workspaceDestination';

export async function navigateWorkspace(destination, router, { agencyId, replace = false } = {}) {
  const isCurrent = captureOrganizationNavigation(useAuthStore(), beginOrganizationNavigation());
  const { hostname, externalPath, ...route } = destination;
  const here = window.location.hostname;
  if (isLocalWorkspaceHost(here)) return router[replace ? 'replace' : 'push'](route);
  let url = new URL(externalPath || router.resolve(route).href, `https://${hostname}`).toString();
  if (hostname !== here && isSuperadminRole(useAuthStore().user?.role)) {
    try {
      const { data } = await api.post('/auth/brand-switch/handoff', {
        targetHost: hostname, ...(agencyId ? { agencyId } : {}),
        rememberGoogle: hasRememberedGoogleAccount(useAuthStore().user)
      }, { skipGlobalLoading: true });
      url = appendBrandSwitchHandoff(url, data?.handoffToken);
    } catch {
      // The destination's auth guard will require sign-in if handoff is unavailable.
    }
  }
  // Reload across workspaces, including HQ slug changes, to discard tenant-local view state.
  if (!isCurrent()) return;
  window.location[replace ? 'replace' : 'assign'](url);
}

export function openTenantWorkspace(agency, router, options = {}) {
  const destination = tenantWorkspaceDestination({
    agency, role: useAuthStore().user?.role,
    hostname: window.location.hostname,
    hostPortalSlug: useBrandingStore().portalHostPortalUrl,
    ...options
  });
  recordTenantVisit(useAuthStore().user?.id, agency.id);
  return navigateWorkspace(destination, router, { agencyId: Number(agency.id) });
}

export function openPlatformWorkspace(router, options = {}) {
  return navigateWorkspace({ ...platformWorkspaceDestination(window.location.hostname), ...options }, router);
}
