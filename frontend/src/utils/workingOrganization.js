import { isBookClubAgency } from './bookClubAgency.js';
import { pickFirstNonDemoTenant } from './demoTenant.js';
import { isTenantOrganizationType, orgMatchesSlug } from './organizationTypes.js';
import { isSchoolCareBridgeOnly } from './schoolCareBridgeTenant.js';

/** One saved choice per person. URL and host hints never replace it. */
const STORAGE_KEY = 'pt_chosen_organization';

function organizationType(org) {
  return String(org?.organization_type || org?.organizationType || '').toLowerCase();
}

export function readChosenOrganizationId(userId) {
  if (typeof localStorage === 'undefined') return null;
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null');
    if (!raw || Number(raw.userId) !== Number(userId)) return null;
    const id = Number(raw.organizationId);
    return Number.isFinite(id) && id > 0 ? id : null;
  } catch {
    return null;
  }
}

export function rememberChosenOrganization(userId, organizationId) {
  if (typeof localStorage === 'undefined') return;
  const user = Number(userId);
  const organization = Number(organizationId);
  if (!Number.isFinite(user) || user <= 0 || !Number.isFinite(organization) || organization <= 0) return;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ userId: user, organizationId: organization }));
  } catch {
    /* ignore quota / private mode */
  }
}

export function clearChosenOrganization() {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    /* ignore */
  }
}

/** An explicit URL can select an active membership. A saved choice is a default for unscoped entry. */
export function activeMemberships(rows) {
  return (Array.isArray(rows) ? rows : []).filter(org => org && ![org.is_active, org.isActive, org.membership_is_active].some(flag => [false, 0, '0'].includes(flag)));
}

export function namedMembership(rows, slug) {
  return activeMemberships(rows).find(org => orgMatchesSlug(org, slug)) || null;
}

export function isStandalonePlotline(org) {
  const flags = org?.feature_flags ?? org?.featureFlags;
  try { return (typeof flags === 'string' ? JSON.parse(flags) : flags)?.plotlineOnly === true; }
  catch { return false; }
}

export function conversaCompanyIds(current, memberships, resourceId = current?.id) {
  // A secure client link or existing email draft can name an authorized
  // resource outside the shell. Its endpoint still checks resource access.
  const rows = Array.isArray(memberships) ? memberships : [];
  const id = Number(resourceId);
  const selected = rows.find(org => Number(org?.id) === id) || (Number(current?.id) === id ? current : null);
  const eligibleSelected = !selected || (activeMemberships([selected]).length && !isStandalonePlotline(selected));
  const tenantIds = activeMemberships(rows).filter(org => !isStandalonePlotline(org) && isTenantOrganizationType(org))
    .map(org => Number(org.agency_id || org.id));
  return [...new Set([...(eligibleSelected ? [id] : []), ...tenantIds].filter(n => Number.isSafeInteger(n) && n > 0))];
}

export function workingOrganizationForNavigation(to, authStore, agencyStore) {
  const memberships = agencyStore?.userAgencies?.length
    ? agencyStore.userAgencies
    : (authStore?.user?.agencies || []);
  const current = agencyStore?.currentAgency?.value ?? agencyStore?.currentAgency ?? null;
  return resolveWorkingOrganization({
    memberships,
    chosenOrganizationId: readChosenOrganizationId(authStore?.user?.id),
    currentOrganization: current,
    routeSlug: to?.params?.organizationSlug || '',
    role: authStore?.user?.role
  });
}

export function resolveWorkingOrganization({
  memberships = [],
  chosenOrganizationId = null,
  currentOrganization = null,
  routeSlug = '',
  role = ''
} = {}) {
  const list = activeMemberships(memberships);
  if (!list.length) return null;
  const roleNorm = String(role || '').toLowerCase();
  const byId = (id) => list.find((org) => Number(org?.id) === Number(id)) || null;

  if (roleNorm === 'school_staff') {
    const portal = list.find((org) => ['school', 'program', 'learning'].includes(organizationType(org)));
    if (portal) return portal;
  }
  if (roleNorm === 'club_manager') {
    const affiliation = list.find((org) => organizationType(org) === 'affiliation' && !isBookClubAgency(org));
    if (affiliation) return affiliation;
  }

  const named = namedMembership(list, routeSlug);
  if (named) return named;
  const chosen = byId(chosenOrganizationId);
  if (chosen) return chosen;

  const current = byId(currentOrganization?.id);
  if (current) return current;

  return pickFirstNonDemoTenant(list)
    || list.find((org) => isTenantOrganizationType(org) && !isBookClubAgency(org) && !isSchoolCareBridgeOnly(org))
    || list.find((org) => isTenantOrganizationType(org) && !isBookClubAgency(org))
    || list.find((org) => !isBookClubAgency(org))
    || list[0]
    || null;
}
