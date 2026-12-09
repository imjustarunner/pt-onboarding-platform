import { beginOrganizationNavigation, captureOrganizationNavigation } from '../utils/organizationNavigation.js';
import {secureReferralPages,secureReferralUrl} from '../utils/secureReferrals';
import {legacyFamilyPortalDestination} from '../utils/legacyFamilyPortal.js';
import { ownsIndependentBusiness } from '../utils/independentBusinessAccess.js';
import { safeLoginDestination } from '../utils/loginHandoff';
import { myScheduleDestination } from '../utils/myScheduleDestination.js';
import { canAccessTicketDesk } from '../utils/ticketAccess.js';
import { schoolCareBridgeRoutes, addSchoolCareBridgeWorkflowAliases } from './schoolCareBridgeRoutes.js';
import { familyBillingRoutes } from './familyBillingRoutes.js';
import { isGuardianWorkspaceRoute } from './guardianRoutePolicy.js';
import { consumeSsoHandoff, isTokenAuthenticationRoute, isLoginEntryRoute, auricwellLoginDestination } from '../utils/loginHandoff';
import { auricWellAccountDestination } from '../utils/familyPortalContext.js';
import { isFundthredHost, fundthredLoginLocation, isFundthredLogin, isFundthredWorkspacePath } from '../utils/fundthred';
import { isPlotlineHost } from '../utils/plotline';
import { isSchoolCareBridgePath, schoolCareBridgePath, schoolCareBridgeWorkflowPath } from '../utils/schoolCareBridge.js';
import { canAccessBillingWorkspace } from '../config/medicalBillingAccess.js';
import { setRememberedGoogleLogin } from '../utils/loginRemember';
import { startActivityTracking } from '../utils/activityTracker';
import { createRouter, createWebHistory } from 'vue-router';
import { preservesClientChartScroll } from '../utils/clientChartNavigation.js';
import { hasRequiredRouteRole } from './routeRoleAccess.js';
import { publicDomainHistory, publicSupportSlugFromHost } from '../utils/publicDomainRouting.js';
import { officeKioskEntryRedirect } from '../utils/officeSite.js';
import { updateItscoDocumentMeta } from '../utils/itscoPublicSeo.js';
import { tenantLegalProfiles, tenantLegalLinks } from '../content/tenantLegalProfiles.js';
import { Capacitor } from '@capacitor/core';
import { useAuthStore } from '../store/auth';
import { useBrandingStore } from '../store/branding';
import { useAgencyStore } from '../store/agency';
import { useOrganizationStore } from '../store/organization';
import { getDashboardRoute } from '../utils/router';
import {providerSchoolPortalDestination} from '../utils/providerSchoolPortalDestination.js';
import { scopedSchoolCareBridgeDestination, isSchoolCareBridgeOnly } from '../utils/schoolCareBridgeTenant.js';
import { activeMemberships, namedMembership, workingOrganizationForNavigation, readChosenOrganizationId } from '../utils/workingOrganization.js';
import { extractAdminPageFromPath } from '../utils/normalizeAdminPageKey.js';
import { useIndirectTimeSessionStore } from '../store/indirectTimeSession';
import { getLoginUrl, getCurrentPortalSlugFromHostCache } from '../utils/loginRedirect';
import { buildOrgLoginPath } from '../utils/orgLoginPath';
import { guessPortalSlugFromHostname } from '../utils/orgScopedPath';
import { isQuickViewHost } from '../utils/subdomain';
import { isFamilyHost } from '../utils/familyCommandCenter';
import { isSupervisor } from '../utils/helpers';
import { hasProviderMobileAccess } from '../utils/providerMobileAccess';
import { isLikelyMobileViewport, isStandalonePwa } from '../utils/pwa';
import { getSchoolStaffWaiverStatus } from '../utils/schoolStaffWaiverGate';
import {serviceWorkspace,isClinicalWorkspacePath} from '../utils/nluWorkspace.js';
import {
  isSchoolOnboardingDemoActive,
  isSchoolOnboardingDemoRoute
} from '../utils/schoolOnboardingDemoContext.js';
import api from '../services/api';
import { navigateWorkspace } from '../services/workspaceNavigation';
import {
  isSuperadminRole, isPlatformWorkspaceHost, isLocalWorkspaceHost,
  tenantWorkspaceDestination, isFamilyPortalRoute
} from '../utils/workspaceDestination';
import { isSummitPlatformRouteSlug, NATIVE_APP_ORG_SLUG } from '../utils/summitPlatformSlugs.js';
import { userChoseWorkOverSummitFromStores } from '../utils/sstcSurfaceChoice.js';
import { isSstcTenantSlug } from '../config/tenantAppProfiles.js';
import { canAccessSchoolPortalsSurfaces } from '../utils/schoolPortalsAccess.js';
import { canAccessSkillBuildersSchoolProgramSurfaces } from '../utils/skillBuildersSchoolProgramAccess.js';
import { getSchoolStaffPortalSlugs as getSchoolStaffPortalSlugsFromAgencies } from '../utils/schoolStaffPortal.js';
import { isBookClubAgency, getBookClubParentSlug } from '../utils/bookClubAgency.js';
import { isLikelyDemoTenant, pickFirstNonDemoTenant, pickOrgSlug } from '../utils/demoTenant.js';
import { signalFreshLogin } from '../composables/useReminderSnooze.js';
import {
  isTenantOrganizationType,
  isNestedOrganizationType,
  orgMatchesSlug,
  getParentAgencyFromOrg,
  getOrgSlug
} from '../utils/organizationTypes.js';

/** Host-implied portal slug (app.itsco.health → itsco), even when /agencies/resolve is empty. */
const resolveHostPortalSlug = (brandingStore = null) => {
  const fromStore = String(brandingStore?.portalHostPortalUrl || '').trim().toLowerCase();
  if (fromStore) return fromStore;
  const fromCache = String(getCurrentPortalSlugFromHostCache() || '').trim().toLowerCase();
  if (fromCache) return fromCache;
  return String(guessPortalSlugFromHostname() || '').trim().toLowerCase() || '';
};

const SCHEDULE_HUB_ROLES = ['admin', 'support', 'super_admin', 'clinical_practice_assistant', 'staff', 'provider_plus'];
/** Hub landing + Staff Schedules busy overlay (providers cannot open buildings/approvals from hub). */
const SCHEDULE_HUB_VIEW_ROLES = [...SCHEDULE_HUB_ROLES, 'provider'];
const STAFF_SCHEDULE_COMPARE_ROLES = ['admin', 'support', 'super_admin', 'clinical_practice_assistant', 'provider_plus', 'provider', 'staff'];

/** School Overview (orgType=school) + All portals + hub + school clients + school digital intakes — not Program Overview (orgType=program). */
function routeRequiresSchoolPortalsFeature(to) {
  const n = String(to?.name || '');
  if (n === 'SchoolPortals' || n === 'OrganizationSchoolPortals') return true;
  if (n === 'SchoolPortalsHub' || n === 'OrganizationSchoolPortalsHub') return true;
  if (n === 'SchoolOperations' || n === 'OrganizationSchoolOperations') return true;
  if (n === 'SchoolClients' || n === 'OrganizationSchoolClients') return true;
  if (n === 'SchoolPortalDigitalIntakes' || n === 'OrganizationSchoolPortalDigitalIntakes') return true;
  if (n === 'SchoolReferralHub' || n === 'OrganizationSchoolReferralHub') return true;
  if (n === 'SchoolOverviewDashboard' || n === 'OrganizationSchoolOverviewDashboard') {
    return String(to.query?.orgType || 'school').toLowerCase() === 'school';
  }
  return false;
}

/** School overview “Program” tab — either school portals or Skill Builders school program must be provisioned. */
function routeRequiresProgramOverviewDashboard(to) {
  const n = String(to?.name || '');
  if (n !== 'SchoolOverviewDashboard' && n !== 'OrganizationSchoolOverviewDashboard') return false;
  return String(to.query?.orgType || '').toLowerCase() === 'program';
}

/** Authenticated Skill Builders school-program admin + event portal (not public/guardian SB pages). */
function routeRequiresSkillBuildersSchoolProgramFeature(to) {
  const n = String(to?.name || '');
  if (n === 'SkillBuildersEventPortal') return true;
  if (n === 'OrganizationSkillBuildersAvailability' || n === 'SkillBuildersAvailability') return true;
  if (n === 'OrganizationSkillBuildersProgramsEvents' || n === 'SkillBuildersProgramsEvents') return true;
  if (n === 'OrganizationSkillBuildersClientManagement' || n === 'SkillBuildersClientManagement') return true;
  if (n === 'OrganizationSkillBuildersMyAvailability' || n === 'SkillBuildersMyAvailability') return true;
  return false;
}
/** Matches Directory “Programs & events” access (nav + dedicated page). */
const SKILL_BUILDERS_PROGRAM_EVENTS_ROLES = [
  'admin',
  'staff',
  'support',
  'super_admin',
  'provider',
  'provider_plus',
  'intern',
  'intern_plus',
  'clinical_practice_assistant'
];
const PROVIDER_PLUS_EXPERIENCE_ROLES = ['provider_plus', 'clinical_practice_assistant'];
/** Client Exchange (office clients): providers browse/post/request, admin/support resolve requests. */
const CLIENT_EXCHANGE_ROLES = [
  'admin',
  'support',
  'staff',
  'super_admin',
  'provider',
  'provider_plus',
  'intern',
  'intern_plus',
  'clinical_practice_assistant',
  'supervisor'
];
/** Full client record / client list — assigned providers, CPAs, and backoffice. */
const CLIENT_RECORD_ROLES = [
  'admin',
  'support',
  'staff',
  'provider',
  'provider_plus',
  'intern',
  'intern_plus',
  'clinical_practice_assistant',
  'super_admin'
];
const NOTE_AID_EMPLOYEE_ROLES = [
  'admin',
  'support',
  'staff',
  'provider',
  'provider_plus',
  'super_admin',
  'intern',
  'intern_plus',
  'clinical_practice_assistant',
  'supervisor',
  'facilitator',
  'school_staff'
];
/** Broad employee gate; SessionRecordingView enforces ITSCO/NLU role + feature flag. */
const SESSION_RECORDING_ROUTE_ROLES = NOTE_AID_EMPLOYEE_ROLES;
const TOOLS_AIDS_ROUTE_SEGMENTS = [
  '/tools-aids',
  '/note-aid',
  '/therapy-notes-generator',
  '/admin/tools-aids',
  '/admin/note-aid',
  '/admin/clinical-note-generator',
  '/admin/session-recording'
];
const isSscPortalSlug = isSummitPlatformRouteSlug;

const isAllowedSscAuthenticatedPath = (path) => {
  const normalized = String(path || '').trim().toLowerCase();
  if (!normalized) return false;
  // Org-scoped admin subtree (each route enforces role). A single `admin(?:/|$)` alternative does not match `/sstc/admin/surveys`.
  if (/^\/[^/]+\/admin(\/|$)/.test(normalized)) return true;
  // Notifications hub lives outside `/admin` (still org-scoped).
  if (/^\/[^/]+\/notifications(\/|$)/.test(normalized)) return true;
  // Summit tenant: member surfaces + club manager dashboard + operations.
  // `home` = participant portal (not "weekly challenges"); `season` = one season workspace. Legacy `challenges` redirects.
  const allowedOrgScoped =
    /^\/[^/]+\/(home(?:\/|$)|my_club_dashboard(?:\/|$)|season(?:\/|$)|challenges(?:\/|$)|messages(?:\/|$)|clubs(?:\/[^/]+(?:\/(?:members|records))?)?(?:\/|$)|join(?:\/|$)|club\/settings(?:\/|$)|club\/seasons(?:\/|$)|dashboard(?:\/|$)|preferences(?:\/|$)|credentials(?:\/|$)|account-info(?:\/|$)|change-password(?:\/|$)|logout(?:\/|$)|club_manager_dashboard(?:\/|$)|operations-dashboard(?:\/|$)|admin-update(?:\/|$))/;
  const allowedGlobal = /^\/(dashboard|preferences|credentials|account-info|change-password|logout|admin-update)(?:\/|$)/;
  return allowedOrgScoped.test(normalized) || allowedGlobal.test(normalized);
};

const isNonAgencyOrgType = (value) => {
  const t = String(value || '').toLowerCase();
  return t === 'school' || t === 'program' || t === 'learning' || t === 'affiliation';
};

/** Bare /:slug/dashboard → Summit club home (no personal HR tabs in query). */
const SSTC_DASHBOARD_PERSONAL_QUERY_KEYS = [
  'tab', 'my', 'sp', 'sso', 'scheduleMode', 'superviseeId', 'employeeId', 'scheduleViewAs', 'programHub', 'sbPrograms', 'programId'
];
const shouldRedirectSscDashboardToMyClub = (query) => {
  const q = query || {};
  return !SSTC_DASHBOARD_PERSONAL_QUERY_KEYS.some((k) => q[k] != null && String(q[k]).length > 0);
};
/** Keep classic personal dashboard for internal staff roles (schedule rail, payroll, etc.). */
const SSTC_ROLES_SKIP_MY_CLUB_DASH_REDIRECT = new Set([
  'provider_plus',
  'clinical_practice_assistant',
  'admin',
  'support',
  'super_admin',
  'superadmin',
  'staff',
  'supervisor'
]);

const isToolsAidsRoute = (to) => {
  const path = String(to?.path || '');
  return TOOLS_AIDS_ROUTE_SEGMENTS.some((segment) => path.includes(segment));
};

const getDefaultOrganizationSlug = () => {
  try {
    const agencyStore = useAgencyStore();
    const authStore = useAuthStore();
    const brandingStore = useBrandingStore();

    const roleNorm = String(authStore.user?.role || '').toLowerCase();
    const isSchoolStaff = roleNorm === 'school_staff';

    const pickSlug = (org) => {
      if (!org) return null;
      return org.portal_url || org.portalUrl || org.slug || null;
    };
    const isPortalOrg = (org) => {
      const t = String(org?.organization_type || org?.organizationType || '').toLowerCase();
      return t === 'school' || t === 'program' || t === 'learning';
    };

    // School staff should default to a SCHOOL portal slug (never the parent agency slug).
    if (isSchoolStaff) {
      const fromCurrent = agencyStore.currentAgency;
      if (fromCurrent && isPortalOrg(fromCurrent)) {
        const s = pickSlug(fromCurrent);
        if (s) return s;
      }

      const fromStoredUserAgenciesRaw = JSON.parse(localStorage.getItem('userAgencies') || '[]');
      const fromStoredUserAgencies = Array.isArray(fromStoredUserAgenciesRaw) ? fromStoredUserAgenciesRaw : [];
      const firstPortal = fromStoredUserAgencies.find((o) => isPortalOrg(o) && pickSlug(o));
      if (firstPortal) return pickSlug(firstPortal);

      const fromLocal = JSON.parse(localStorage.getItem('currentAgency') || 'null');
      if (fromLocal && isPortalOrg(fromLocal) && pickSlug(fromLocal)) return pickSlug(fromLocal);
    }

    const named = agencyStore.routeOrganization;
    if (!isSchoolStaff && named && isTenantOrganizationType(named) && !isBookClubAgency(named)) return pickSlug(named);
    const curAgency = agencyStore.currentAgency;
    const storedList = JSON.parse(localStorage.getItem('userAgencies') || '[]');
    const storedArr = Array.isArray(storedList) ? storedList : [];
    const membershipPool = [
      ...storedArr,
      ...(Array.isArray(agencyStore.userAgencies) ? agencyStore.userAgencies : []),
      ...(Array.isArray(authStore.user?.agencies) ? authStore.user.agencies : [])
    ];
    if (!isSchoolStaff && !['super_admin', 'superadmin'].includes(roleNorm)) {
      const liveMemberships = agencyStore.userAgencies?.length
        ? agencyStore.userAgencies : (authStore.user?.agencies || []);
      const chosenId = readChosenOrganizationId(authStore.user?.id);
      const chosen = liveMemberships.find(org => Number(org.id) === Number(chosenId)
        && isTenantOrganizationType(org) && !isBookClubAgency(org) && !isSchoolCareBridgeOnly(org));
      const chosenSlug = chosen && pickSlug(chosen);
      if (chosenSlug) return chosenSlug;
    }
    const fromStore = curAgency?.slug || curAgency?.portal_url;
    if (fromStore) {
      if (!isSchoolStaff && isPortalOrg(curAgency)) {
        const p = String(curAgency.parent_slug || curAgency.parentSlug || '').trim();
        if (p) return p;
      }
      if (isBookClubAgency(curAgency)) {
        const parentSlug = getBookClubParentSlug(curAgency, storedArr);
        if (parentSlug) return parentSlug;
      }
      if (isLikelyDemoTenant(curAgency)) {
        const preferred = pickFirstNonDemoTenant(membershipPool);
        const preferredSlug = preferred ? pickOrgSlug(preferred) : '';
        if (preferredSlug) return preferredSlug;
      }
      return fromStore;
    }

    const isAffiliation = (org) => String(org?.organization_type || org?.organizationType || '').toLowerCase() === 'affiliation';
    const isTenant = (org) => {
      const t = String(org?.organization_type || org?.organizationType || '').toLowerCase();
      return !t || t === 'agency' || t === 'life_coach' || t === 'consultant';
    };
    const tenantPool = storedArr.filter((o) => isTenant(o) && pickSlug(o) && !isBookClubAgency(o));
    const firstTenant = pickFirstNonDemoTenant(tenantPool) || tenantPool[0] || null;
    if (firstTenant) return pickSlug(firstTenant);

    // Prefer Summit affiliations (not book clubs) when picking from stored user agencies
    const firstAffiliation = storedArr.find((o) => isAffiliation(o) && !isBookClubAgency(o) && pickSlug(o));
    if (firstAffiliation) return pickSlug(firstAffiliation);

    const fromUserAgencies = authStore.user?.agencies?.[0]?.slug;
    if (fromUserAgencies) return fromUserAgencies;

    const fromStoredUserAgencies = storedArr[0] || null;
    const storedSlug = fromStoredUserAgencies?.slug || fromStoredUserAgencies?.portal_url || fromStoredUserAgencies?.portalUrl || null;
    if (storedSlug) return storedSlug;

    const fromLocal = JSON.parse(localStorage.getItem('currentAgency') || 'null');
    const localSlug = fromLocal?.slug || fromLocal?.portal_url || fromLocal?.portalUrl || null;
    if (localSlug) return localSlug;

    // Custom-domain portals: host resolves to portalUrl (portal_url or slug).
    const fromPortalHost = brandingStore.portalHostPortalUrl;
    if (fromPortalHost) return fromPortalHost;
  } catch (e) {
    // ignore
  }
  return null;
};

/** True when hostname already identifies this portal slug (custom domain or subdomain); path must stay flat (no /{slug}/…). */
const isPortalHostSlugRedundantInPath = (brandingStore, segmentSlug) => {
  const h = resolveHostPortalSlug(brandingStore);
  const s = String(segmentSlug || '').trim().toLowerCase();
  return Boolean(h && s && h === s);
};

const getAgencyPortalKey = (agency) =>
  String(agency?.slug || agency?.portal_url || agency?.portalUrl || '').trim().toLowerCase();

const findKnownAgencyByPortalKey = (portalKey, agencyStore, authStore) => {
  const key = String(portalKey || '').trim().toLowerCase();
  if (!key) return null;
  const lists = [
    agencyStore.currentAgency ? [agencyStore.currentAgency] : [],
    Array.isArray(agencyStore.userAgencies) ? agencyStore.userAgencies : [],
    Array.isArray(agencyStore.agencies) ? agencyStore.agencies : [],
    Array.isArray(authStore.user?.agencies) ? authStore.user.agencies : [],
    getStoredUserAgencies()
  ];
  for (const list of lists) {
    const match = list.find((agency) => getAgencyPortalKey(agency) === key);
    if (match) return match;
  }
  return null;
};

/** Strip /{hostPortal} prefix on dedicated app hosts (app.itsco.health → flat /dashboard). */
const flattenPathForHostPortal = (targetPath, brandingStore) => {
  const raw = String(targetPath || '/').trim() || '/';
  const hostPortal = resolveHostPortalSlug(brandingStore);
  if (!hostPortal) return raw;
  const prefix = `/${hostPortal}`;
  if (raw === prefix || raw.startsWith(`${prefix}/`)) {
    return raw === prefix ? '/' : raw.slice(prefix.length) || '/';
  }
  return raw;
};

const routes = [
  { path: '/assistant-reviews', name: 'AssistantHumanReviews', component: () => import('../views/assistants/AssistantHumanReviewView.vue'), meta: { requiresAuth: true } },
  { path: '/assistant', name: 'AssistantDashboard', component: () => import('../views/assistants/AssistantDashboardView.vue'), meta: { requiresAuth: true, requiresRole: ['assistant'], assistantSurface: true } },
  { path: '/admin/attendance-fees', name: 'PlatformAttendanceFeeDefaults', component: () => import('../views/admin/AttendanceFeeDefaultsView.vue'), meta: { requiresAuth: true, requiresRole: ['super_admin'] } },
  { path: '/admin/assistant-teams', name: 'AssistantTeams', component: () => import('../views/assistants/AssistantTeamsView.vue'), meta: { requiresAuth: true, requiresRole: ['super_admin'] } },
  {
    path: '/meeting-times',
    name: 'MeetingTimes',
    component: () => import('../views/MeetingTimesView.vue'),
    meta: { requiresAuth: true }
  },
  {
    path: '/:organizationSlug/meeting-times',
    name: 'OrganizationMeetingTimes',
    component: () => import('../views/MeetingTimesView.vue'),
    meta: { requiresAuth: true, organizationSlug: true }
  },
  {
    path: '/:organizationSlug/reserve-meeting/:token',
    name: 'OrganizationMeetingReservation',
    component: () => import('../views/public/MeetingReservationView.vue'),
    meta: { requiresGuest: false, organizationSlug: true }
  },
  {
    path: '/reserve-meeting/:token',
    name: 'MeetingReservation',
    component: () => import('../views/public/MeetingReservationView.vue'),
    meta: { requiresGuest: false }
  },
  ...(window.location.hostname === 'auricwell.com' ? [{path:'/app/:pathMatch(.*)*', name:'AuricWellAppEntry', beforeEnter: to => {window.location.assign(to.fullPath); return false;}, component: {template:'<p>Opening AuricWell…</p>'}}] : []),
  { path: '/family-website', name: 'FamilyWebsite', component: () => import('../views/public/FamilyWebsite.vue'), meta: { publicMarketingHub: true, hideNav: true, familyWebsite: true } },
  { path: '/plotline/app', name: 'PlotlineEntry', component: () => import('../views/PlotlineEntryView.vue'), meta: { plotlineEntry: true, hideNav: true } },
  { path: '/plotline/setup', name: 'PlotlineSetup', component: () => import('../views/public/PlotlineStartView.vue'), meta: { plotlineEntry: true, hideNav: true } },
  { path: '/plotline/verify', name: 'PlotlineVerify', component: () => import('../views/public/PlotlineStartView.vue'), meta: { plotlineEntry: true, hideNav: true } },
  { path: '/plotline/brand/:agencyId', name: 'PlotlineBrandSetup', component: () => import('../views/public/PlotlineStartView.vue'), meta: { plotlineEntry: true, requiresAuth: true, hideNav: true } },
  { path: '/plotline/company/:agencyId', name: 'PlotlineCompany', component: () => import('../views/PlotlineCompanyView.vue'), meta: { plotlineEntry: true, requiresAuth: true, hideNav: true } },
  { path: '/fundthred/noteworthy', name: 'NoteworthyWebsite', component: () => import('../views/public/NoteworthyPayrollWebsite.vue'), meta: { publicMarketingHub: true, hideNav: true, fundthred: true } },
  { path: '/fundthred/noteworthy/demo', name: 'NoteworthyDemo', component: () => import('../views/public/NoteworthyPayrollDemo.vue'), meta: { publicMarketingHub: true, hideNav: true, fundthred: true } },
  { path: '/fundthred/noteworthy/start', name: 'NoteworthyStart', component: () => import('../views/public/NoteworthyStartView.vue'), meta: { hideNav: true, fundthred: true, noteworthyEntry: true } },
  { path: '/fundthred/noteworthy/verify', name: 'NoteworthyVerify', component: () => import('../views/public/NoteworthyStartView.vue'), meta: { hideNav: true, fundthred: true, noteworthyEntry: true } },
  { path: '/fundthred/noteworthy/accept-invite', name: 'NoteworthyInvite', component: () => import('../views/public/NoteworthyStartView.vue'), meta: { hideNav: true, fundthred: true, noteworthyEntry: true } },
  { path: '/fundthred/noteworthy/app/operations', name: 'NoteworthyOperations', component: () => import('../views/NoteworthyOperatorView.vue'), meta: { requiresAuth: true, hideNav: true, fundthred: true, noteworthyEntry: true } },
  { path: '/fundthred/noteworthy/app/:agencyId?/payroll/:periodId?', name: 'NoteworthyPayroll', component: () => import('../views/NoteworthyWorkspaceView.vue'), meta: { requiresAuth: true, hideNav: true, fundthred: true, noteworthyEntry: true } },
  { path: '/fundthred/noteworthy/app/:agencyId/agreements', name: 'NoteworthyAgreements', component: () => import('../views/NoteworthyWorkspaceView.vue'), meta: { requiresAuth: true, hideNav: true, fundthred: true, noteworthyEntry: true } },
  { path: '/fundthred/noteworthy/app/:agencyId?', name: 'NoteworthyWorkspace', component: () => import('../views/NoteworthyWorkspaceView.vue'), meta: { requiresAuth: true, hideNav: true, fundthred: true, noteworthyEntry: true } },
  { path: '/fundthred/:section(product|solutions|services|pricing|resources|start)?', name: 'FundThredWebsite', component: () => import('../views/public/FundThredWebsite.vue'), meta: { publicMarketingHub: true, hideNav: true, fundthred: true, publicMarketingTitle: 'FundThred | Finance operations' } },
  { path: '/fundthred/app/collections', name: 'FundThredCollections', component: () => import('../views/FundThredCollectionsView.vue'), meta: { requiresAuth: true, hideNav: true, fundthred: true } },
  { path: '/fundthred/app', name: 'FundThredEntry', component: () => import('../views/FundThredEntryView.vue'), meta: { hideNav: true, fundthred: true, fundthredEntry: true } },
  { path: '/fundthred/login', redirect: () => fundthredLoginLocation() },
  { path: '/:organizationSlug/finance-operations',  name: 'OrganizationFinanceOperations', component: () => import('../views/FinanceOperationsView.vue'), meta: { requiresAuth: true, organizationSlug: true, hideNav: true, fundthred: true } },
  { path: '/finance-operations', name: 'FinanceOperations', component: () => import('../views/FinanceOperationsView.vue'), meta: { requiresAuth: true, hideNav: true, fundthred: true } },
  ...schoolCareBridgeRoutes,
  { path: '/records-request', name: 'AuricWellRecordsRequest', component: () => import('../components/records/RecordsRequests.vue'), meta: { requiresGuest: false, publicMarketingHub: true } },
  { path: '/records-manager', name: 'AuricWellRecordsManager', component: () => import('../views/RecordsManagerView.vue'), meta: { requiresAuth: true } },
  { path: '/my-records', name: 'AuricWellMyRecords', component: () => import('../views/RecordsManagerView.vue'), props: { portal: true }, meta: { requiresAuth: true, requiresRole: ['client_guardian', 'client'] } },
  { path: '/schoolcarebridge/:section?', name: 'SchoolCareBridgeWebsite', component: () => import('../views/public/SchoolCareBridgeWebsite.vue'), meta: { publicMarketingHub: true } },
  { path: '/p/schoolcarebridge/:section?', redirect: to => ({ path: '/schoolcarebridge' + (to.params.section ? '/' + to.params.section : ''), query: to.query, hash: to.hash }) },

  { path: '/latinx/:section?', name: 'LatinxProviderDirectory', component: () => import('../views/public/ProviderDirectoryView.vue'), meta: { requiresGuest: false, publicMarketingHub: true, hideNav: true, publicMarketingTitle: 'Latinx Therapist Project CO | Provider Directory' } },
  { path: '/provider-directory/:directorySlug/:section?', name: 'PublicProviderDirectory', component: () => import('../views/public/ProviderDirectoryView.vue'), meta: { requiresGuest: false, publicMarketingHub: true, hideNav: true, publicMarketingTitle: 'Provider Directory' } },
  { path: '/:organizationSlug/email-compose', name: 'OrganizationEmailComposer', component: () => import('../views/EmailComposerView.vue'), meta: { requiresAuth: true, hideNav: true, organizationSlug: true } },
  { path: '/email-compose', name: 'EmailComposer', component: () => import('../views/EmailComposerView.vue'), meta: { requiresAuth: true, hideNav: true } },
  { path: '/quick-view/email-compose', name: 'QuickViewEmailComposer', component: () => import('../views/EmailComposerView.vue'), meta: { publicQuickView: true, hideNav: true } },
  ...Object.entries(secureReferralPages).map(([slug,site])=>({path:site.path,name:`SecureReferral-${slug}`,component:()=>import('../views/public/PublicSecureReferralView.vue'),props:{agencySlug:slug},meta:{requiresGuest:false,hideNav:true,publicCareEntry:true}})),
  {path:'/tisireferrals',redirect:'/innerstrengthreferrals'},
  {path:'/referrals/review',name:'SecureReferralSignature',component:()=>import('../views/public/PublicSecureReferralSignView.vue'),meta:{requiresGuest:false,hideNav:true,publicCareEntry:true}},
  {path:'/admin/secure-referrals/:agencySlug/:id?',name:'SecureReferralStaffReview',component:()=>import('../views/admin/SecureReferralReviewView.vue'),meta:{requiresAuth:true,requiresRole:['admin','support','super_admin']}},
  ...['itsco','nlu','tisi','rise','mh4kidz','kimi'].flatMap(slug=>[
    {path:`/p/${slug}/enroll`,name:`CareEnroll-${slug}`,component:()=>import('../views/public/PublicCareEntryView.vue'),props:{agencySlug:slug,mode:'enroll'},meta:{requiresGuest:false,hideNav:true,publicCareEntry:true}},
    {path:`/p/${slug}/make-a-referral`,name:`CareReferral-${slug}`,component:()=>import('../views/public/PublicCareEntryView.vue'),beforeEnter:secureReferralUrl(slug)?()=>{window.location.assign(secureReferralUrl(slug));return false;}:undefined,props:{agencySlug:slug,mode:'referral'},meta:{requiresGuest:false,hideNav:true,publicCareEntry:true}},
    {path:`/p/${slug}/referrals`,redirect:`/p/${slug}/make-a-referral`},
    {path:`/p/${slug}/referral`,redirect:to=>({path:`/p/${slug}/make-a-referral`,query:to.query})}
  ]),
  {path:'/admin/website-referrals/:agencySlug/:id',name:'PublicCareReferralReview',component:()=>import('../views/admin/PublicCareReferralReviewView.vue'),meta:{requiresAuth:true,requiresRole:['admin','support','super_admin']}},
  {path:'/:organizationSlug/admin/website-referrals/:agencySlug/:id',name:'ScopedPublicCareReferralReview',component:()=>import('../views/admin/PublicCareReferralReviewView.vue'),meta:{requiresAuth:true,requiresRole:['admin','support','super_admin'],organizationSlug:true}},
  ...['itsco','nlu','ptco','tisi','rise','mh4kidz','range','kimi'].map(slug=>({path:`/p/${slug}/referral-network`,name:`ReferralNetwork-${slug}`,component:()=>import('../views/public/PublicReferralNetworkView.vue'),props:{slug},meta:{requiresGuest:false,publicMarketingHub:true}})),
  {path:'/staff-text-assistant/:requestId',name:'StaffTextAssistant',component:()=>import('../views/StaffTextAssistantView.vue'),meta:{requiresAuth:true}},
  {path:'/community-standards',name:'CommunityStandards',component:()=>import('../views/public/CommunityStandardsView.vue'),meta:{requiresGuest:false}},
  ...['itsco','nlu','kimi','ptco','rise','range','mh4kidz','tisi'].flatMap(slug=>[
    {path:`/p/${slug}/community-standards`,name:`CommunityStandards-${slug}`,component:()=>import('../views/public/CommunityStandardsView.vue'),meta:{requiresGuest:false}},
    {path:`/p/${slug}/live-chat-support`,name:`LiveChatSupport-${slug}`,component:()=>import('../views/public/LiveChatSupportView.vue'),props:{agencySlug:slug},meta:{requiresGuest:false}}
  ]),
  { path: '/privacy-review', name: 'PrivacyReview', component: () => import('../components/ActivityProtectionPanel.vue'), props: { review: true }, meta: { requiresAuth: true, accountSecurity: true } },
  { path: '/:organizationSlug/provider-update-instructions/:pushId/:sectionKey', name: 'OrganizationProviderUpdateInstructions', component: () => import('../views/provider/ProviderUpdateInstructionsView.vue'), meta: { requiresAuth: true, organizationSlug: true } },
  { path: '/provider-update-instructions/:pushId/:sectionKey', name: 'ProviderUpdateInstructions', component: () => import('../views/provider/ProviderUpdateInstructionsView.vue'), meta: { requiresAuth: true } },
  { path: '/provider-update-security-verified', name: 'ProviderUpdateSecurityVerified', component: () => import('../views/public/ProviderUpdateSecurityVerifiedView.vue'), meta: { requiresAuth: true, accountSecurity: true } },
  { path: '/employment-notice', name: 'EmploymentNotice', component: () => import('../views/EmploymentNoticeView.vue'), meta: { hideNav: true } },
  { path: '/account-security', name: 'AccountSecurity', component: () => import('../components/AccountSecurityPanel.vue'), meta: { requiresAuth: true, accountSecurity: true } },
  {path:'/billing/complete/:token?',name:'PaymentTask',component:()=>import('../views/PaymentTaskView.vue'),meta:{requiresAuth:true}},
  ...familyBillingRoutes,
  { path: '/:organizationSlug/admin/organization-agreements', name: 'OrganizationScopedAgreements', component: () => import('../views/admin/OrganizationAgreementsView.vue'), meta: { requiresAuth: true, organizationSlug: true } },
  { path: '/admin/organization-agreements', name: 'OrganizationAgreements', component: () => import('../views/admin/OrganizationAgreementsView.vue'), meta: { requiresAuth: true } },
  { path: '/admin/website-analytics/auricwell', name: 'AuricwellWebsiteAnalytics', component: () => import('../views/admin/AuricwellWebsiteAnalyticsView.vue'), meta: { requiresAuth: true, requiresRole: ['super_admin'] } },
  { path: '/admin/support-review', name: 'SupportEmailReview', component: () => import('../views/admin/SupportEmailReviewView.vue'), meta: { requiresAuth: true, requiresRole: ['admin', 'support', 'super_admin'] } },
  { path: '/:organizationSlug/admin/support-review', name: 'OrganizationSupportEmailReview', component: () => import('../views/admin/SupportEmailReviewView.vue'), meta: { requiresAuth: true, requiresRole: ['admin', 'support', 'super_admin'], organizationSlug: true } },
  // Public school finder (no auth). Must be before "/:organizationSlug".
  {
    path: '/schools',
    name: 'SchoolFinder',
    component: () => import('../views/school/SchoolFinderView.vue'),
    meta: { requiresGuest: false }
  },
  // Public school referral packet finder (tenant-branded). Must be before catch-all org routes.
  {
    path: '/:organizationSlug/school-referral',
    name: 'PublicSchoolReferralFinder',
    component: () => import('../views/school/PublicSchoolReferralFinderView.vue'),
    meta: { requiresGuest: false, organizationSlug: true, publicSchoolReferral: true }
  },
  {
    path: '/:organizationSlug/district-schedule/:districtSlug?',
    name: 'PublicDistrictSchedule',
    component: () => import('../views/school/PublicDistrictScheduleView.vue'),
    meta: { requiresGuest: false, organizationSlug: true, publicDistrictSchedule: true }
  },
  {
    path: '/p/kimi/:section?', name: 'KimiPublicWebsite', component: () => import('../views/public/KimiPublicWebsite.vue'),
    meta: { requiresGuest: false, publicMarketingHub: true, publicMarketingTitle: 'Kimi Cain | Life Coaching' }
  },
  {
    path: '/p/nlu/:section?', name: 'NluPublicWebsite', component: () => import('../views/public/NluPublicWebsite.vue'),
    meta: { requiresGuest: false, publicMarketingHub: true, publicMarketingTitle: 'Next Level Up | Learning and Counseling Centers' }
  },
  {
    path: '/p/itsco/:section?/:providerSlug?', name: 'ItscoPublicWebsite', component: () => import('../views/public/ItscoPublicWebsite.vue'),
    meta: { requiresGuest: false, publicMarketingHub: true, publicMarketingTitle: 'ITSCO | In The School Counselors' }
  },
  {
    path: '/p/range/:section?', name: 'MentalRangePublicWebsite', component: () => import('../views/public/MentalRangePublicWebsite.vue'),
    meta: { requiresGuest: false, publicMarketingHub: true, publicMarketingTitle: 'Mental Range Collective | Stronger Together' }
  },
  {
    path: '/p/mh4kidz/:section?', name: 'Mh4kidzPublicWebsite', component: () => import('../views/public/Mh4kidzPublicWebsite.vue'),
    meta: { requiresGuest: false, publicMarketingHub: true, publicMarketingTitle: 'MH4Kidz | Stronger kids. Brighter tomorrows.' }
  },
  {
    path: '/p/rise/:section?',
    name: 'RisePublicWebsite',
    component: () => import('../views/public/RisePublicWebsite.vue'),
    meta: { requiresGuest: false, publicMarketingHub: true, publicMarketingTitle: 'Rise Revive | Counseling and Coaching' }
  },
  {
    path: '/p/ptco/:section?/:service?',
    name: 'PtcoPublicWebsite',
    component: () => import('../views/public/PtcoPublicWebsite.vue'),
    meta: { requiresGuest: false, publicMarketingHub: true, publicMarketingTitle: 'Plot Twist Co. | Your Next Chapter' }
  },
  {
    path: '/michael',
    name: 'MichaelMendezPublicWebsite',
    component: () => import('../views/public/MichaelWebsiteEntry.vue'),
    meta: { requiresGuest: false, publicMarketingHub: true, publicMarketingTitle: 'Michael V. Mendez | Private Practice & AI Systems' }
  },
  {
    path: '/michael/:page(services|coaching|running-coaching|college-planning|college-coach-consulting|private-practice|scale-your-practice|ai-development|business-growth|nonprofits|packages|work|about|contact|pay|privacy|terms)',
    name: 'MichaelMendezOfferPage',
    component: () => import('../views/public/MichaelWebsiteEntry.vue'),
    meta: { requiresGuest: false, publicMarketingHub: true, publicMarketingTitle: 'Michael V. Mendez Consulting' }
  },
  // Public marketing hub — optional markdown subpages (must be before single-segment /p/:hubSlug).
  {
    path: '/p/:hubSlug/:subPageSlug',
    name: 'PublicMarketingHubSubPage',
    component: () => import('../views/public/PublicMarketingHubSubPageView.vue'),
    meta: { requiresGuest: false, publicMarketingHub: true }
  },
  // Public marketing hub — namespace /p/:hubSlug (multi-agency events + hub branding). Must stay before /:organizationSlug.
  // Router picks TISI marketing landing vs event-hub layout by slug.
  {
    path: '/p/:hubSlug',
    name: 'PublicMarketingHub',
    component: () => import('../views/public/PublicMarketingPageRouter.vue'),
    meta: { requiresGuest: false, publicMarketingHub: true }
  },
  {
    path: '/intake/:publicKey',
    name: 'PublicIntakeSigning',
    component: () => import('../views/PublicIntakeSigningView.vue'),
    meta: { requiresGuest: false }
  },
  {
    path: '/preferences-form/:publicKey',
    name: 'PublicPreferencesForm',
    component: () => import('../views/PublicPreferencesFormView.vue'),
    meta: { requiresGuest: false }
  },
  {
    path: '/sign/documents',
    name: 'ClinicalDocumentRequest',
    component: () => import('../views/public/ClinicalDocumentRequestView.vue'),
    meta: { requiresGuest: false, public: true, hideNav: true }
  },
  {
    path: '/sign/treatment-plan/:publicKey',
    name: 'PublicTreatmentPlanAck',
    component: () => import('../views/PublicTreatmentPlanAckView.vue'),
    meta: { public: true }
  },
  {
    path: '/quick-view/d/:token',
    name: 'QuickViewDeliveryAccess',
    component: () => import('../views/QuickViewAccessView.vue'),
    meta: { requiresGuest: false, publicQuickView: true, quickViewDelivery: true, hideNav: true }
  },
  {
    path: '/d/:token',
    name: 'QuickViewDeliveryShort',
    component: () => import('../views/QuickViewAccessView.vue'),
    meta: { requiresGuest: false, publicQuickView: true, quickViewDelivery: true, hideNav: true }
  },
  {
    path: '/family',
    name: 'FamilyCommandCenter',
    component: () => import('../views/FamilyCommandCenterView.vue'),
    meta: { requiresGuest: false, publicQuickView: true, hideNav: true, familyCommandCenter: true }
  },
  {
    path: '/quick-view',
    name: 'QuickViewLauncher',
    component: () => import('../views/QuickViewLauncherView.vue'),
    meta: { requiresGuest: false, publicQuickView: true, hideNav: true }
  },
  {
    path: '/qv',
    name: 'QuickViewHomeAlias',
    component: () => import('../views/QuickViewLauncherView.vue'),
    meta: { requiresGuest: false, publicQuickView: true, hideNav: true }
  },
  {
    path: '/quick-view/app',
    name: 'QuickViewApp',
    component: () => import('../views/QuickViewAccessView.vue'),
    meta: { requiresGuest: false, publicQuickView: true, hideNav: true, quickViewSessionOnly: true }
  },
  {
    path: '/t/:token',
    name: 'QuickViewTokenShort',
    component: () => import('../views/QuickViewAccessView.vue'),
    meta: { requiresGuest: false, publicQuickView: true, hideNav: true }
  },
  {
    path: '/quick-view/:token',
    name: 'QuickViewAccess',
    component: () => import('../views/QuickViewAccessView.vue'),
    meta: { requiresGuest: false, publicQuickView: true, hideNav: true }
  },
  {
    path: '/secure-message/:token',
    name: 'SecureMessageClaim',
    component: () => import('../views/SecureMessageClaimView.vue'),
    meta: { requiresGuest: false }
  },
  {
    path: '/email-opt-out/:token',
    name: 'EmailOptOut',
    component: () => import('../views/EmailOptOutView.vue'),
    meta: { requiresGuest: false, hideNav: true }
  },
  {
    path: '/report-misdirected-email/:token',
    name: 'MisdirectedEmailReport',
    component: () => import('../views/MisdirectedEmailReportView.vue'),
    meta: { requiresGuest: false, hideNav: true }
  },
  {
    path: '/values-alignment',
    name: 'ValuesAlignmentGuest',
    component: () => import('../views/valuesAlignment/ValuesAlignmentAssessmentView.vue'),
    meta: { requiresGuest: false, guestValuesAlignment: true }
  },
  {
    path: '/athlete-readiness',
    name: 'AthleteReadinessGuest',
    component: () => import('../views/athleteReadiness/AthleteReadinessAssessmentView.vue'),
    meta: { requiresGuest: false, guestAthleteReadiness: true }
  },
  {
    path: '/student-success',
    name: 'StudentSuccessGuest',
    component: () => import('../views/studentSuccess/StudentSuccessAssessmentView.vue'),
    meta: { requiresGuest: false, guestStudentSuccess: true }
  },
  {
    path: '/college-readiness',
    name: 'CollegeReadinessGuest',
    component: () => import('../views/collegeReadiness/CollegeReadinessAssessmentView.vue'),
    meta: { requiresGuest: false, guestCollegeReadiness: true }
  },
  {
    path: '/relationship-health',
    name: 'RelationshipHealthGuest',
    component: () => import('../views/relationshipHealth/RelationshipHealthAssessmentView.vue'),
    meta: { requiresGuest: false, guestRelationshipHealth: true }
  },
  {
    path: '/teen-wellbeing',
    name: 'TeenWellBeingGuest',
    component: () => import('../views/teenWellBeing/TeenWellBeingAssessmentView.vue'),
    meta: { requiresGuest: false, guestTeenWellBeing: true }
  },
  {
    path: '/personal-fulfillment',
    name: 'PersonalFulfillmentGuest',
    component: () => import('../views/personalFulfillment/PersonalFulfillmentAssessmentView.vue'),
    meta: { requiresGuest: false, guestPersonalFulfillment: true }
  },
  {
    path: '/digital-wellness',
    name: 'DigitalWellnessGuest',
    component: () => import('../views/digitalWellness/DigitalWellnessAssessmentView.vue'),
    meta: { requiresGuest: false, guestDigitalWellness: true }
  },
  {
    path: '/mens-life',
    name: 'MensLifeGuest',
    component: () => import('../views/mensLife/MensLifeAssessmentView.vue'),
    meta: { requiresGuest: false, guestMensLife: true }
  },
  {
    path: '/marriage-alignment',
    name: 'MarriageAlignmentGuest',
    component: () => import('../views/marriageAlignment/MarriageAlignmentAssessmentView.vue'),
    meta: { requiresGuest: false, guestMarriageAlignment: true }
  },
  {
    path: '/parenting-confidence',
    name: 'ParentingConfidenceGuest',
    component: () => import('../views/parentingConfidence/ParentingConfidenceAssessmentView.vue'),
    meta: { requiresGuest: false, guestParentingConfidence: true }
  },
  {
    path: '/burden-purpose',
    name: 'BurdenPurposeGuest',
    component: () => import('../views/burdenPurpose/BurdenPurposeAssessmentView.vue'),
    meta: { requiresGuest: false, guestBurdenPurpose: true }
  },
  {
    path: '/family-functioning',
    name: 'FamilyFunctioningGuest',
    component: () => import('../views/familyFunctioning/FamilyFunctioningAssessmentView.vue'),
    meta: { requiresGuest: false, guestFamilyFunctioning: true }
  },
  {
    path: '/savage-blueprint',
    name: 'SavageBlueprintGuest',
    component: () => import('../views/savageBlueprint/SavageBlueprintAssessmentView.vue'),
    meta: { requiresGuest: false, guestSavageBlueprint: true }
  },
  {
    path: '/reward-regulation',
    name: 'RewardRegulationGuest',
    component: () => import('../views/rewardRegulation/RewardRegulationAssessmentView.vue'),
    meta: { requiresGuest: false, guestRewardRegulation: true }
  },
  {
    path: '/life-balance',
    name: 'LifeBalanceGuest',
    component: () => import('../views/lifeBalance/LifeBalanceAssessmentView.vue'),
    meta: { requiresGuest: false, guestLifeBalance: true }
  },
  {
    path: '/life-balance-form/:publicKey',
    name: 'LifeBalanceIntakeStart',
    component: () => import('../views/lifeBalance/LifeBalanceAssessmentView.vue'),
    meta: { requiresGuest: false }
  },
  {
    path: '/lbw/:accessToken',
    name: 'LifeBalancePublicShort',
    component: () => import('../views/lifeBalance/LifeBalanceAssessmentView.vue'),
    meta: { requiresGuest: false }
  },
  {
    path: '/:organizationSlug/life-balance/:accessToken',
    name: 'LifeBalancePublic',
    component: () => import('../views/lifeBalance/LifeBalanceAssessmentView.vue'),
    meta: { requiresGuest: false, organizationSlug: true }
  },
  {
    path: '/life-balance/assessment/:assessmentId',
    name: 'LifeBalanceAuthAssessmentGlobal',
    component: () => import('../views/lifeBalance/LifeBalanceAssessmentView.vue'),
    meta: { requiresAuth: true }
  },
  {
    path: '/:organizationSlug/life-balance/assessment/:assessmentId',
    name: 'LifeBalanceAuthAssessment',
    component: () => import('../views/lifeBalance/LifeBalanceAssessmentView.vue'),
    meta: { requiresAuth: true, organizationSlug: true }
  },

  // Assessment Deliverables Hub — assigned token routes (all 16 families)
  {
    path: '/values-alignment/:accessToken',
    name: 'ValuesAlignmentToken',
    component: () => import('../views/valuesAlignment/ValuesAlignmentAssessmentView.vue'),
    meta: { requiresGuest: false }
  },
  {
    path: '/:organizationSlug/values-alignment/:accessToken',
    name: 'ValuesAlignmentTokenOrg',
    component: () => import('../views/valuesAlignment/ValuesAlignmentAssessmentView.vue'),
    meta: { requiresGuest: false, organizationSlug: true }
  },
  {
    path: '/teen-wellbeing/:accessToken',
    name: 'TeenWellBeingToken',
    component: () => import('../views/teenWellBeing/TeenWellBeingAssessmentView.vue'),
    meta: { requiresGuest: false }
  },
  {
    path: '/:organizationSlug/teen-wellbeing/:accessToken',
    name: 'TeenWellBeingTokenOrg',
    component: () => import('../views/teenWellBeing/TeenWellBeingAssessmentView.vue'),
    meta: { requiresGuest: false, organizationSlug: true }
  },
  {
    path: '/personal-fulfillment/:accessToken',
    name: 'PersonalFulfillmentToken',
    component: () => import('../views/personalFulfillment/PersonalFulfillmentAssessmentView.vue'),
    meta: { requiresGuest: false }
  },
  {
    path: '/:organizationSlug/personal-fulfillment/:accessToken',
    name: 'PersonalFulfillmentTokenOrg',
    component: () => import('../views/personalFulfillment/PersonalFulfillmentAssessmentView.vue'),
    meta: { requiresGuest: false, organizationSlug: true }
  },
  {
    path: '/digital-wellness/:accessToken',
    name: 'DigitalWellnessToken',
    component: () => import('../views/digitalWellness/DigitalWellnessAssessmentView.vue'),
    meta: { requiresGuest: false }
  },
  {
    path: '/:organizationSlug/digital-wellness/:accessToken',
    name: 'DigitalWellnessTokenOrg',
    component: () => import('../views/digitalWellness/DigitalWellnessAssessmentView.vue'),
    meta: { requiresGuest: false, organizationSlug: true }
  },
  {
    path: '/mens-life/:accessToken',
    name: 'MensLifeToken',
    component: () => import('../views/mensLife/MensLifeAssessmentView.vue'),
    meta: { requiresGuest: false }
  },
  {
    path: '/:organizationSlug/mens-life/:accessToken',
    name: 'MensLifeTokenOrg',
    component: () => import('../views/mensLife/MensLifeAssessmentView.vue'),
    meta: { requiresGuest: false, organizationSlug: true }
  },
  {
    path: '/marriage-alignment/:accessToken',
    name: 'MarriageAlignmentToken',
    component: () => import('../views/marriageAlignment/MarriageAlignmentAssessmentView.vue'),
    meta: { requiresGuest: false }
  },
  {
    path: '/:organizationSlug/marriage-alignment/:accessToken',
    name: 'MarriageAlignmentTokenOrg',
    component: () => import('../views/marriageAlignment/MarriageAlignmentAssessmentView.vue'),
    meta: { requiresGuest: false, organizationSlug: true }
  },
  {
    path: '/parenting-confidence/:accessToken',
    name: 'ParentingConfidenceToken',
    component: () => import('../views/parentingConfidence/ParentingConfidenceAssessmentView.vue'),
    meta: { requiresGuest: false }
  },
  {
    path: '/:organizationSlug/parenting-confidence/:accessToken',
    name: 'ParentingConfidenceTokenOrg',
    component: () => import('../views/parentingConfidence/ParentingConfidenceAssessmentView.vue'),
    meta: { requiresGuest: false, organizationSlug: true }
  },
  {
    path: '/burden-purpose/:accessToken',
    name: 'BurdenPurposeToken',
    component: () => import('../views/burdenPurpose/BurdenPurposeAssessmentView.vue'),
    meta: { requiresGuest: false }
  },
  {
    path: '/:organizationSlug/burden-purpose/:accessToken',
    name: 'BurdenPurposeTokenOrg',
    component: () => import('../views/burdenPurpose/BurdenPurposeAssessmentView.vue'),
    meta: { requiresGuest: false, organizationSlug: true }
  },
  {
    path: '/family-functioning/:accessToken',
    name: 'FamilyFunctioningToken',
    component: () => import('../views/familyFunctioning/FamilyFunctioningAssessmentView.vue'),
    meta: { requiresGuest: false }
  },
  {
    path: '/:organizationSlug/family-functioning/:accessToken',
    name: 'FamilyFunctioningTokenOrg',
    component: () => import('../views/familyFunctioning/FamilyFunctioningAssessmentView.vue'),
    meta: { requiresGuest: false, organizationSlug: true }
  },
  {
    path: '/savage-blueprint/:accessToken',
    name: 'SavageBlueprintToken',
    component: () => import('../views/savageBlueprint/SavageBlueprintAssessmentView.vue'),
    meta: { requiresGuest: false }
  },
  {
    path: '/:organizationSlug/savage-blueprint/:accessToken',
    name: 'SavageBlueprintTokenOrg',
    component: () => import('../views/savageBlueprint/SavageBlueprintAssessmentView.vue'),
    meta: { requiresGuest: false, organizationSlug: true }
  },
  {
    path: '/reward-regulation/:accessToken',
    name: 'RewardRegulationToken',
    component: () => import('../views/rewardRegulation/RewardRegulationAssessmentView.vue'),
    meta: { requiresGuest: false }
  },
  {
    path: '/:organizationSlug/reward-regulation/:accessToken',
    name: 'RewardRegulationTokenOrg',
    component: () => import('../views/rewardRegulation/RewardRegulationAssessmentView.vue'),
    meta: { requiresGuest: false, organizationSlug: true }
  },
  {
    path: '/athlete-readiness/:accessToken',
    name: 'AthleteReadinessToken',
    component: () => import('../views/athleteReadiness/AthleteReadinessAssessmentView.vue'),
    meta: { requiresGuest: false }
  },
  {
    path: '/:organizationSlug/athlete-readiness/:accessToken',
    name: 'AthleteReadinessTokenOrg',
    component: () => import('../views/athleteReadiness/AthleteReadinessAssessmentView.vue'),
    meta: { requiresGuest: false, organizationSlug: true }
  },
  {
    path: '/student-success/:accessToken',
    name: 'StudentSuccessToken',
    component: () => import('../views/studentSuccess/StudentSuccessAssessmentView.vue'),
    meta: { requiresGuest: false }
  },
  {
    path: '/:organizationSlug/student-success/:accessToken',
    name: 'StudentSuccessTokenOrg',
    component: () => import('../views/studentSuccess/StudentSuccessAssessmentView.vue'),
    meta: { requiresGuest: false, organizationSlug: true }
  },
  {
    path: '/college-readiness/:accessToken',
    name: 'CollegeReadinessToken',
    component: () => import('../views/collegeReadiness/CollegeReadinessAssessmentView.vue'),
    meta: { requiresGuest: false }
  },
  {
    path: '/:organizationSlug/college-readiness/:accessToken',
    name: 'CollegeReadinessTokenOrg',
    component: () => import('../views/collegeReadiness/CollegeReadinessAssessmentView.vue'),
    meta: { requiresGuest: false, organizationSlug: true }
  },
  {
    path: '/relationship-health/:accessToken',
    name: 'RelationshipHealthToken',
    component: () => import('../views/relationshipHealth/RelationshipHealthAssessmentView.vue'),
    meta: { requiresGuest: false }
  },
  {
    path: '/:organizationSlug/relationship-health/:accessToken',
    name: 'RelationshipHealthTokenOrg',
    component: () => import('../views/relationshipHealth/RelationshipHealthAssessmentView.vue'),
    meta: { requiresGuest: false, organizationSlug: true }
  },
  {
    path: '/careers',
    name: 'PublicCareersHost',
    component: () => import('../views/public/PublicCareersView.vue'),
    meta: { requiresGuest: false }
  },
  {
    path: '/careers/jobs/:jobId',
    name: 'PublicJobDescriptionHost',
    component: () => import('../views/public/PublicJobDescriptionView.vue'),
    meta: { requiresGuest: false }
  },
  {
    path: '/careers/:agencySlug/jobs/:jobId/apply',
    name: 'PublicJobApplication',
    component: () => import('../views/public/PublicJobApplicationView.vue'),
    meta: { requiresAuth: false, hideNav: true }
  },
  {
    path: '/careers/:agencySlug/jobs/:jobId',
    name: 'PublicJobDescription',
    component: () => import('../views/public/PublicJobDescriptionView.vue'),
    meta: { requiresGuest: false }
  },
  {
    path: '/careers/:agencySlug',
    name: 'PublicCareers',
    component: () => import('../views/public/PublicCareersView.vue'),
    meta: { requiresGuest: false }
  },
  {
    path: '/public/hiring/reference/:token',
    name: 'HiringReferenceForm',
    component: () => import('../views/public/HiringReferenceFormView.vue'),
    meta: { requiresGuest: false }
  },
  {
    path: '/i/:publicKey',
    name: 'PublicIntakeSigningShort',
    component: () => import('../views/PublicIntakeSigningView.vue'),
    meta: { requiresGuest: false }
  },
  {
    path: '/registration-receipt/:submissionId',
    name: 'RegistrationReceipt',
    component: () => import('../views/public/RegistrationReceiptView.vue'),
    meta: { requiresGuest: false }
  },
  {
    path: '/school-onboarding/start/:token',
    name: 'SchoolOnboardingStart',
    component: () => import('../views/schoolOnboarding/SchoolOnboardingStartView.vue'),
    meta: { requiresGuest: false }
  },
  {
    path: '/school-onboarding/login',
    redirect: '/login'
  },
  {
    path: '/intake/:demoKey(juniper-lantern-demo-en|juniper-lantern-demo-es)',
    name: 'SchoolDemoPacket',
    component: () => import('../views/schoolOnboarding/FictionalEnrollmentPacket.vue'),
    meta: { requiresGuest: false, public: true }
  },
  {
    path: '/school-onboarding/demo',
    name: 'SchoolOnboardingStandaloneDemo',
    component: () => import('../views/schoolOnboarding/SchoolOnboardingDemoView.vue'),
    meta: { requiresGuest: false, schoolOnboardingStandaloneDemo: true }
  },
  {
    path: '/school-onboarding/:token/demo',
    name: 'SchoolOnboardingDemo',
    component: () => import('../views/schoolOnboarding/SchoolOnboardingDemoView.vue'),
    meta: { requiresGuest: false }
  },
  {
    path: '/school-onboarding/:token/:step?',
    name: 'SchoolOnboarding',
    component: () => import('../views/schoolOnboarding/SchoolOnboardingShellView.vue'),
    meta: { requiresGuest: false }
  },
  {
    path: '/school-visit-change/:token',
    name: 'SchoolVisitChange',
    component: () => import('../views/public/SchoolVisitChangeView.vue'),
    meta: { requiresGuest: false }
  },
  {
    path: '/school-visits/:bookingId/manage',
    name: 'SchoolVisitManage',
    component: () => import('../views/admin/SchoolVisitManageView.vue'),
    meta: { requiresAuth: true }
  },
  {
    path: '/school-reinit/:token',
    name: 'SchoolReinitPublic',
    component: () => import('../views/public/SchoolReinitPublicView.vue'),
    meta: { requiresGuest: false }
  },
  {
    path: '/:organizationSlug/school-reinit/:token',
    name: 'OrganizationSchoolReinitPublic',
    component: () => import('../views/public/SchoolReinitPublicView.vue'),
    meta: { requiresGuest: false, organizationSlug: true }
  },
  {
    path: '/provider-year-update/:token',
    name: 'ProviderYearUpdatePublic',
    component: () => import('../views/public/ProviderYearUpdatePublicView.vue'),
    meta: { requiresGuest: false }
  },
  {
    path: '/client-renewal/:token',
    name: 'PublicClientRenewal',
    component: () => import('../views/public/PublicClientRenewalView.vue'),
    meta: { requiresGuest: false }
  },
  {
    path: '/family-documents/:token',
    name: 'FamilyDocumentSession',
    component: () => import('../views/public/FamilyDocumentSessionView.vue'),
    meta: { requiresGuest: false }
  },
  {
    path: '/:organizationSlug/family-documents/:token',
    name: 'OrganizationFamilyDocumentSession',
    component: () => import('../views/public/FamilyDocumentSessionView.vue'),
    meta: { requiresGuest: false, organizationSlug: true }
  },
  {
    path: '/family-introduction/reminders/:token',
    name: 'FamilyIntroductionReminder',
    component: () => import('../views/public/FamilyIntroductionReminderView.vue'),
    meta: { requiresGuest: false }
  },
  {
    path: '/:organizationSlug/family-introduction/reminders/:token',
    name: 'OrganizationFamilyIntroductionReminder',
    component: () => import('../views/public/FamilyIntroductionReminderView.vue'),
    meta: { requiresGuest: false, organizationSlug: true }
  },
  {
    path: '/:organizationSlug/client-renewal/:token',
    name: 'OrganizationPublicClientRenewal',
    component: () => import('../views/public/PublicClientRenewalView.vue'),
    meta: { requiresGuest: false, organizationSlug: true }
  },
  {
    path: '/client-action/:token',
    name: 'ProviderActionPublic',
    component: () => import('../views/public/ProviderActionPublicView.vue'),
    meta: { requiresGuest: false }
  },
  {
    path: '/ca/:token',
    name: 'ProviderActionPublicShort',
    component: () => import('../views/public/ProviderActionPublicView.vue'),
    meta: { requiresGuest: false }
  },
  {
    path: '/:organizationSlug/client-action/:token',
    name: 'OrganizationProviderActionPublic',
    component: () => import('../views/public/ProviderActionPublicView.vue'),
    meta: { requiresGuest: false, organizationSlug: true }
  },
  {
    path: '/:organizationSlug/provider-year-update/:token',
    name: 'OrganizationProviderYearUpdatePublic',
    component: () => import('../views/public/ProviderYearUpdatePublicView.vue'),
    meta: { requiresGuest: false, organizationSlug: true }
  },

  {
    path: '/provider-update/:token',
    name: 'ProviderUpdatePublic',
    component: () => import('../views/public/ProviderUpdatePublicView.vue'),
    meta: { requiresGuest: false }
  },
  {
    path: '/:organizationSlug/provider-update/:token',
    name: 'OrganizationProviderUpdatePublic',
    component: () => import('../views/public/ProviderUpdatePublicView.vue'),
    meta: { requiresGuest: false, organizationSlug: true }
  },
  {
    path: '/admin-update/:token',
    name: 'AdminUpdatePublic',
    component: () => import('../views/public/AdminUpdatePublicView.vue'),
    meta: { requiresAuth: true }
  },
  {
    path: '/:organizationSlug/admin-update/:token',
    name: 'OrganizationAdminUpdatePublic',
    component: () => import('../views/public/AdminUpdatePublicView.vue'),
    meta: { requiresAuth: true, organizationSlug: true }
  },
  {
    path: '/event-rsvp/:token',
    name: 'CompanyEventRsvp',
    component: () => import('../views/public/CompanyEventRsvpView.vue'),
    meta: { requiresGuest: false }
  },
  {
    path: '/conversa/events/:eventOrganization/:eventSlug',
    name: 'ConversaEvent',
    component: () => import('../views/public/CompanyEventStaffView.vue'),
    meta: { requiresGuest: false, hideNav: true }
  },
  {
    path: '/conversa/login/:organizationSlug',
    name: 'ConversaLogin',
    component: () => import('../views/LoginView.vue'),
    meta: { requiresGuest: true, organizationSlug: true, hideNav: true }
  },
  {
    path: '/company-events/:eventId/staff/:token',
    name: 'CompanyEventStaff',
    component: () => import('../views/public/CompanyEventStaffView.vue'),
    meta: { requiresGuest: false, hideNav: true }
  },
  {
    path: '/company-events/:eventId',
    name: 'CompanyEventPublic',
    component: () => import('../views/public/CompanyEventPublicView.vue'),
    meta: { requiresGuest: false }
  },
  {
    path: '/find-provider/:agencyId',
    name: 'PublicProviderFinder',
    component: () => import('../views/PublicProviderFinderView.vue'),
    meta: { requiresGuest: false }
  },
  {
    path: '/supervision/agreements',
    name: 'MySupervisionAgreements',
    component: () => import('../views/supervision/MySupervisionAgreementsView.vue'),
    meta: { requiresAuth: true }
  },
  {
    path: '/supervision/sessions/:sessionId/presentation',
    name: 'SupervisionPresentation',
    component: () => import('../views/supervision/SupervisionPresentationBuilderView.vue'),
    meta: { requiresAuth: true }
  },
  // Join supervision (no org slug): resolve session → redirect to /{slug}/join/supervision/:id
  {
    path: '/join/supervision/:sessionId',
    name: 'JoinSupervision',
    component: () => import('../views/MeetingJoinEntry.vue'),
    meta: { requiresGuest: false }
  },
  // Join team meeting (no org slug): resolve event → redirect to /{slug}/join/team-meeting/:id
  {
    path: '/interview/:interviewAgencySlug/video/:eventId',
    name: 'BrandedInterview',
    component: () => import('../views/MeetingJoinEntry.vue'),
    meta: { requiresGuest: false, hideNav: true }
  },
  {
    path: '/interview-rsvp/:token',
    name: 'InterviewRsvp',
    component: () => import('../views/teamMeeting/PersonalMeetingInvitationView.vue'),
    meta: { requiresAuth: false }
  },
  {
    path: '/join/invitation/:token',
    name: 'PersonalMeetingInvitation',
    alias: '/:organizationSlug/join/invitation/:token',
    component: () => import('../views/teamMeeting/PersonalMeetingInvitationView.vue'),
    meta: { requiresAuth: false }
  },
  {
    path: '/join/team-meeting/:eventId',
    name: 'JoinTeamMeeting',
    component: () => import('../views/MeetingJoinEntry.vue'),
    meta: { requiresGuest: false }
  },
  { path: '/plans', name: 'PlatformPlans', component: () => import('../views/public/PlatformPlansView.vue'), meta: { requiresAuth: false } },
  { path: '/my-portal', name: 'DependentPortal', component: () => import('../views/guardian/DependentPortalView.vue'), meta: { requiresAuth: true } },
  { path: '/my-virtual-office', name: 'PrivateVirtualOffice', component: () => import('../views/PrivateVirtualOfficeView.vue'), meta: { requiresAuth: true } },
  { path: '/:organizationSlug/my-virtual-office', name: 'OrganizationPrivateVirtualOffice', component: () => import('../views/PrivateVirtualOfficeView.vue'), meta: { requiresAuth: true, organizationSlug: true } },
  // Provider My Room public lobby join (photo required; never auto-admits)
  {
    path: '/join/my-room/:slug',
    name: 'JoinMyRoom',
    component: () => import('../views/JoinMyRoomView.vue'),
    meta: { requiresGuest: false }
  },
  // Public upcoming event listings (no auth; agency slug must match agencies.slug)
  {
    path: '/open-events/:agencySlug',
    name: 'PublicAgencyEventsOpen',
    component: () => import('../views/public/PublicAgencyEventsView.vue'),
    meta: { requiresGuest: false, publicAgencyEventsOpen: true }
  },
  {
    path: '/open-events/:agencySlug/enroll',
    name: 'PublicAgencyEnrollOpen',
    component: () => import('../views/public/PublicAgencyEnrollView.vue'),
    meta: { requiresGuest: false, publicAgencyEnrollOpen: true }
  },
  {
    path: '/open-events/:agencySlug/skill-builders',
    name: 'PublicOpenEventsLegacySkillBuilders',
    component: () => import('../views/public/PublicOpenEventsLegacyRedirectView.vue'),
    meta: { requiresGuest: false }
  },
  {
    path: '/open-events/:agencySlug/programs/:programSlug/events',
    name: 'PublicProgramEventsOpen',
    component: () => import('../views/public/PublicSkillBuildersProgramEventsView.vue'),
    meta: { requiresGuest: false }
  },
  {
    path: '/open-events/:agencySlug/programs/:programSlug/enroll',
    name: 'PublicProgramEnrollOpen',
    component: () => import('../views/public/PublicProgramEnrollHubView.vue'),
    meta: { requiresGuest: false }
  },
  {
    path: '/open-events/:agencySlug/kiosk',
    redirect: (to) => `/${to.params.agencySlug}/kiosk`,
    meta: { requiresGuest: false }
  },
  {
    path: '/sms-programs/:agencyId/:program/:page(consent|privacy|terms)',
    name: 'SmsProgramPage',
    component: () => import('../views/public/SmsProgramPage.vue'),
    meta: { requiresGuest: false, hideNav: true }
  },
  {
    path: '/sms-consent/example/:brandSlug',
    name: 'SmsConsentExample',
    component: () => import('../views/public/SmsConsentView.vue'),
    meta: { requiresGuest: false, smsConsentExample: true, hideNav: true }
  },
  {
    path: '/sms-consent/sign',
    name: 'SmsConsentSign',
    component: () => import('../views/public/SmsConsentView.vue'),
    meta: { requiresGuest: false, hideNav: true }
  },
  ...Object.values(tenantLegalProfiles).flatMap(profile => tenantLegalLinks(profile).map(link => ({
    path: link.path,
    alias: [`/p/${profile.slug}/${link.type}`, ...(link.type === 'privacypolicy' ? [`/p/${profile.slug}/privacy`, `/p/${profile.slug}/privacy-policy`] : link.type === 'platformhipaa' ? [`/p/${profile.slug}/hipaa`] : [])],
    name: `TenantLegal-${profile.slug}-${link.type}`,
    component: () => import('../views/public/LegalDocumentView.vue'),
    meta: { requiresGuest: false, legalDocType: link.type, legalOrganizationSlug: profile.slug }
  }))),
  {
    path: '/messaging',
    name: 'PublicMessagingGuide',
    component: () => import('../views/public/LegalDocumentView.vue'),
    meta: { requiresGuest: false, legalDocType: 'messaging' }
  },
  {
    path: '/:organizationSlug/messaging',
    name: 'OrganizationMessagingGuide',
    component: () => import('../views/public/LegalDocumentView.vue'),
    meta: { requiresGuest: false, legalDocType: 'messaging', organizationSlug: true }
  },
  {
    path: '/terms',
    name: 'LegalTerms',
    component: () => import('../views/public/LegalDocumentView.vue'),
    meta: { requiresGuest: false, legalDocType: 'terms' }
  },
  {
    path: '/privacypolicy',
    alias: ['/privacy', '/privacy-policy'],
    name: 'LegalPrivacyPolicy',
    component: () => import('../views/public/LegalDocumentView.vue'),
    meta: { requiresGuest: false, legalDocType: 'privacypolicy' }
  },
  {
    path: '/publicproof',
    name: 'LegalPublicProof',
    component: () => import('../views/public/LegalDocumentView.vue'),
    meta: { requiresGuest: false, legalDocType: 'publicproof' }
  },
  {
    path: '/platformhipaa',
    alias: ['/hipaa'],
    name: 'LegalPlatformHipaa',
    component: () => import('../views/public/LegalDocumentView.vue'),
    meta: { requiresGuest: false, legalDocType: 'platformhipaa' }
  },
  {
    path: '/support',
    name: 'PublicSupport',
    // Dedicated tenant hosts (app.itsco.health) flatten /itsco/support → /support.
    // Marketing sites (theinnerstrengthinstitute.com/support) use the agency page.
    // SSTC/Summit hosts keep the Strava/platform SupportView.
    component: () => {
      const host = resolveHostPortalSlug();
      const siteSlug = typeof window !== 'undefined' ? publicSupportSlugFromHost(window.location.hostname) : '';
      if (siteSlug || (host && !isSummitPlatformRouteSlug(host) && !isSstcTenantSlug(host))) {
        return import('../views/public/AgencyPublicSupportView.vue');
      }
      return import('../views/public/SupportView.vue');
    },
    meta: { requiresGuest: false }
  },
  {
    path: '/plotline/support',
    name: 'PlotlinePublicSupport',
    component: () => import('../views/public/PlotlineSupportView.vue'),
    meta: { requiresGuest: false, hideNav: true, isPublicPortal: true, plotlineSupport: true }
  },
  {
    path: '/public/hiring/reference/:token/support',
    name: 'PlotlineReferenceSupport',
    component: () => import('../views/public/PlotlineSupportView.vue'),
    meta: { requiresGuest: false, hideNav: true, isPublicPortal: true, plotlineSupport: true }
  },
  {
    path: '/support/:agencySlug',
    name: 'AgencyPublicSupportAlias',
    component: () => import('../views/public/AgencyPublicSupportView.vue'),
    meta: { requiresGuest: false }
  },
  {
    path: '/:organizationSlug/terms',
    name: 'OrganizationLegalTerms',
    component: () => import('../views/public/LegalDocumentView.vue'),
    meta: { requiresGuest: false, legalDocType: 'terms', organizationSlug: true }
  },
  {
    path: '/:organizationSlug/privacypolicy',
    name: 'OrganizationLegalPrivacyPolicy',
    component: () => import('../views/public/LegalDocumentView.vue'),
    meta: { requiresGuest: false, legalDocType: 'privacypolicy', organizationSlug: true }
  },
  {
    path: '/:organizationSlug/publicproof',
    name: 'OrganizationLegalPublicProof',
    component: () => import('../views/public/LegalDocumentView.vue'),
    meta: { requiresGuest: false, legalDocType: 'publicproof', organizationSlug: true }
  },
  {
    path: '/:organizationSlug/platformhipaa',
    name: 'OrganizationLegalPlatformHipaa',
    component: () => import('../views/public/LegalDocumentView.vue'),
    meta: { requiresGuest: false, legalDocType: 'platformhipaa', organizationSlug: true }
  },
  {
    path: '/:organizationSlug/support',
    name: 'OrganizationPublicSupport',
    component: () => import('../views/public/AgencyPublicSupportView.vue'),
    meta: { requiresGuest: false, organizationSlug: true }
  },
  {
    path: '/staff-events/:eventId',
    name: 'StaffEventDetails',
    component: () => import('../views/StaffEventView.vue'),
    meta: { requiresAuth: true }
  },
  {
    path: '/staff-polls/:pollId',
    name: 'StaffPoll',
    component: () => import('../views/StaffPollView.vue'),
    meta: { requiresAuth: true }
  },
  {
    path: '/:organizationSlug/staff-polls/:pollId',
    name: 'OrganizationStaffPoll',
    component: () => import('../views/StaffPollView.vue'),
    meta: { requiresAuth: true, organizationSlug: true }
  },
  {
    path: '/communications',
    name: 'PublicCommunicationsProof',
    component: () => import('../views/admin/CommunicationsFeedView.vue'),
    meta: { requiresGuest: false }
  },
  {
    path: '/:organizationSlug/communications',
    redirect: (to) => ({
      path: `/${to.params.organizationSlug}/admin/communications/feed`,
      query: { ...to.query, tab: to.query?.tab || 'proof' }
    }),
    meta: { requiresAuth: true, organizationSlug: true }
  },
  // Branded program events (portal slug = agencies.slug on the program org)
  {
    path: '/:organizationSlug/programs/:programSlug/events',
    name: 'PublicProgramEvents',
    component: () => import('../views/public/PublicSkillBuildersProgramEventsView.vue'),
    meta: { requiresGuest: false, organizationSlug: true, publicSkillBuildersEventsBranding: true }
  },
  {
    path: '/nlu/programs/tplust/enroll',
    alias: ['/nextlevelup/programs/tplust/enroll', '/nextleveluplcc/programs/tplust/enroll', '/open-events/nlu/programs/tplust/enroll'],
    redirect: to => ({ path: '/join/nlu/learning', query: { ...to.query, program: 'bridge' } }),
    meta: { requiresGuest: false }
  },
  {
    path: '/:organizationSlug/programs/:programSlug/enroll',
    name: 'PublicProgramEnroll',
    component: () => import('../views/public/PublicProgramEnrollHubView.vue'),
    meta: { requiresGuest: false, organizationSlug: true, publicSkillBuildersProgramEnrollBranding: true }
  },
  {
    path: '/:organizationSlug/kiosk',
    name: 'OrganizationSkillBuildersEventKioskEntry',
    component: () => import('../views/KioskEntryView.vue'),
    meta: { requiresGuest: false, organizationSlug: true }
  },
  {
    path: '/:organizationSlug/skill-builders/kiosk/:eventId',
    name: 'OrganizationSkillBuildersEventKioskStation',
    component: () => import('../views/public/PublicSkillBuildersEventKioskStationView.vue'),
    meta: { requiresGuest: false, organizationSlug: true }
  },
  {
    // Program-event kiosk station (non–Skill Builders events). Reached
    // automatically from the shared /:organizationSlug/kiosk PIN entry
    // when the unlocked event's `kind` is `program_event`. Has its own
    // path so a coordinator can also bookmark / scan-QR straight into a
    // station for a specific event.
    path: '/:organizationSlug/program-event/kiosk/:eventId',
    name: 'OrganizationProgramEventKioskStation',
    component: () => import('../views/public/PublicProgramEventKioskStationView.vue'),
    meta: { requiresGuest: false, organizationSlug: true }
  },
  {
    path: '/:organizationSlug/event-day-kiosk',
    name: 'OrganizationEventDayKiosk',
    component: () => import('../views/public/PublicEventDayKioskView.vue'),
    meta: { requiresGuest: false, organizationSlug: true }
  },
  {
    path: '/:organizationSlug/school-events/kiosk',
    name: 'OrganizationSchoolEventsKiosk',
    component: () => import('../views/public/PublicSchoolEventsKioskView.vue'),
    meta: { requiresGuest: false, organizationSlug: true }
  },
  {
    path: '/school-events/kiosk',
    name: 'FlatSchoolEventsKiosk',
    component: () => import('../views/public/PublicSchoolEventsKioskView.vue'),
    meta: { requiresGuest: false, flatEventKiosk: true }
  },
  // Public services hub + finder pages (counseling, tutoring)
  {
    path: '/:organizationSlug/services',
    name: 'PublicAgencyServicesHub',
    component: () => import('../views/public/PublicAgencyServicesHubView.vue'),
    meta: { requiresGuest: false, organizationSlug: true }
  },
  {
    path: '/:organizationSlug/providers',
    name: 'PublicAgencyProviderDirectory',
    component: () => import('../views/public/PublicCounselorFinderView.vue'),
    props: { directoryOnly: true },
    meta: { requiresGuest: false, organizationSlug: true }
  },
  {
    path: '/:organizationSlug/find-counselor',
    name: 'PublicCounselorFinder',
    component: () => import('../views/public/PublicCounselorFinderView.vue'),
    meta: { requiresGuest: false, organizationSlug: true }
  },
  {
    path: '/:organizationSlug/choose-provider',
    name: 'PublicChooseProvider',
    component: () => import('../views/public/PublicChooseProviderView.vue'),
    meta: { requiresGuest: false, organizationSlug: true }
  },
  {
    path: '/:organizationSlug/find-tutor',
    name: 'PublicTutorFinder',
    component: () => import('../views/public/PublicTutorFinderView.vue'),
    meta: { requiresGuest: false, organizationSlug: true }
  },
  {
    path: '/:organizationSlug/find-coach',
    name: 'PublicCoachFinder',
    component: () => import('../views/public/PublicCoachFinderGate.vue'),
    meta: { requiresGuest: false, organizationSlug: true, serviceType: 'coaching' }
  },
  {
    path: '/:organizationSlug/find-consultant',
    name: 'PublicConsultantFinder',
    component: () => import('../views/public/PublicPractitionerBookingView.vue'),
    meta: { requiresGuest: false, organizationSlug: true, serviceType: 'consulting' }
  },
  {
    path: '/:organizationSlug/provider/:providerId',
    name: 'PublicProviderProfile',
    component: () => import('../views/public/PublicProviderProfileView.vue'),
    meta: { requiresGuest: false, organizationSlug: true }
  },
  {
    path: '/:organizationSlug/book/:providerId',
    name: 'PublicProviderBook',
    component: () => import('../views/public/PublicPractitionerBookingView.vue'),
    meta: { requiresGuest: false, organizationSlug: true, publicProviderBook: true }
  },
  {
    path: '/:organizationSlug/book-session',
    name: 'PublicUnifiedBooking',
    component: () => import('../views/public/PublicUnifiedBookingView.vue'),
    meta: { requiresGuest: false, organizationSlug: true, publicUnifiedBooking: true }
  },

  {
    path: '/discovery/:token',
    name: 'PublicDiscoverySessionDedicated',
    component: () => import('../views/public/PublicDiscoverySessionView.vue'),
    meta: { requiresGuest: false, publicDiscovery: true }
  },
  {
    path: '/:organizationSlug/discovery/:token',
    name: 'PublicDiscoverySession',
    component: () => import('../views/public/PublicDiscoverySessionView.vue'),
    meta: { requiresGuest: false, organizationSlug: true, publicDiscovery: true }
  },
  // Short public URL: /{agencySlug}/events (same data as /open-events/{agencySlug})
  {
    path: '/:organizationSlug/events',
    name: 'PublicAgencyEventsBranded',
    component: () => import('../views/public/PublicAgencyEventsView.vue'),
    meta: { requiresGuest: false, organizationSlug: true, publicAgencyEventsBranding: true }
  },
  {
    path: '/:organizationSlug/enroll',
    name: 'PublicAgencyEnrollBranded',
    component: () => import('../views/public/PublicAgencyEnrollView.vue'),
    meta: { requiresGuest: false, organizationSlug: true, publicAgencyEnrollBranding: true }
  },
  // Flat event kiosk routes for custom-domain portals (app.{agency}.health strips /{slug} prefix).
  // Must stay before /:organizationSlug so /kiosk is not mistaken for org slug "kiosk" → /kiosk/login.
  {
    path: '/kiosk',
    name: 'FlatEventKioskEntry',
    component: () => import('../views/KioskEntryView.vue'),
    meta: { requiresGuest: false, flatEventKiosk: true }
  },
  {
    path: '/skill-builders/kiosk/:eventId',
    name: 'FlatSkillBuildersEventKioskStation',
    component: () => import('../views/public/PublicSkillBuildersEventKioskStationView.vue'),
    meta: { requiresGuest: false, flatEventKiosk: true }
  },
  {
    path: '/program-event/kiosk/:eventId',
    name: 'FlatProgramEventKioskStation',
    component: () => import('../views/public/PublicProgramEventKioskStationView.vue'),
    meta: { requiresGuest: false, flatEventKiosk: true }
  },
  {
    path: '/school-referral',
    name: 'FlatPublicSchoolReferralFinder',
    component: () => import('../views/school/PublicSchoolReferralFinderView.vue'),
    meta: { requiresGuest: false, flatSchoolReferral: true, publicSchoolReferral: true }
  },
  {
    path: '/district-schedule/:districtSlug?',
    name: 'FlatPublicDistrictSchedule',
    component: () => import('../views/school/PublicDistrictScheduleView.vue'),
    meta: { requiresGuest: false, flatDistrictSchedule: true, publicDistrictSchedule: true }
  },
  // Organization-specific routes (supports Agency, School, Program, Learning)
  ...['learning','learning-plans','learning-sessions','students/:clientId'].map((path,index)=>({path:`/:organizationSlug/${path}`,name:`OrganizationTutoringLearning${index}`,component:()=>import('../views/tutoring/TutoringStudentsView.vue'),meta:{requiresAuth:true,organizationSlug:true}})),
  ...['learning','learning-plans','learning-sessions','students/:clientId'].map((path,index)=>({path:`/${path}`,name:`TutoringLearning${index}`,component:()=>import('../views/tutoring/TutoringStudentsView.vue'),meta:{requiresAuth:true}})),
  {path:'/:organizationSlug/students',name:'OrganizationTutoringStudents',component:()=>import('../views/tutoring/TutoringStudentsView.vue'),meta:{requiresAuth:true,organizationSlug:true}},
  {path:'/:organizationSlug/clients',redirect:to=>({path:`/${to.params.organizationSlug}/students`,query:to.query}),meta:{requiresAuth:true,organizationSlug:true}},
  {path:'/:organizationSlug/tutoring-profile',name:'OrganizationTutoringProfile',component:()=>import('../views/tutoring/TutoringProfileView.vue'),meta:{requiresAuth:true,organizationSlug:true}},
  {path:'/:organizationSlug/childcare',name:'OrganizationChildcareShifts',component:()=>import('../views/ChildcareShiftsView.vue'),meta:{requiresAuth:true,organizationSlug:true}},
  {path:'/students',name:'TutoringStudents',component:()=>import('../views/tutoring/TutoringStudentsView.vue'),meta:{requiresAuth:true}},
  {path:'/clients',redirect:to=>({path:'/students',query:to.query}),meta:{requiresAuth:true}},
  {path:'/clients/:clientId(\\d+)',redirect:to=>({name:'ClientProfile',params:{clientId:to.params.clientId},query:to.query,hash:to.hash})},
  {path:'/:organizationSlug/clients/:clientId(\\d+)',redirect:to=>({name:'OrganizationClientProfile',params:to.params,query:to.query,hash:to.hash})},
  {path:'/tutoring-profile',name:'TutoringProfile',component:()=>import('../views/tutoring/TutoringProfileView.vue'),meta:{requiresAuth:true}},
  {path:'/childcare',name:'ChildcareShifts',component:()=>import('../views/ChildcareShiftsView.vue'),meta:{requiresAuth:true}},
  // Root org path redirects directly to the branded login page — splash was removed.
  {
    path: '/:organizationSlug',
    redirect: (to) => ({ path: `/${to.params.organizationSlug}/login` })
  },
  // Child portal login under agency path: /itsco/rudy/login (matches before flat /:slug/login).
  {
    path: '/:parentOrgSlug/:organizationSlug/login',
    name: 'ParentOrganizationLogin',
    component: () => import('../views/LoginView.vue'),
    meta: { requiresGuest: true, organizationSlug: true, parentOrgSlug: true }
  },
  {
    path: '/:organizationSlug/login',
    name: 'OrganizationLogin',
    component: () => import('../views/LoginView.vue'),
    meta: { requiresGuest: true, organizationSlug: true }
  },
  {
    path: '/:organizationSlug/signup',
    name: 'OrganizationParticipantSignup',
    component: () => import('../views/ParticipantSignupView.vue'),
    meta: { requiresGuest: false, organizationSlug: true }
  },
  {
    path: '/:organizationSlug/signup/club-manager',
    name: 'OrganizationClubManagerSignup',
    component: () => import('../views/ClubManagerSignupView.vue'),
    meta: { requiresGuest: true, organizationSlug: true }
  },
  {
    path: '/:organizationSlug/clubs/:clubId',
    name: 'SscPublicClub',
    component: () => import('../views/SstcPublicClubView.vue'),
    meta: { requiresGuest: false, organizationSlug: true }
  },
  {
    path: '/:organizationSlug/clubs/:clubId/members',
    name: 'SscClubMembersDirectory',
    component: () => import('../views/SstcClubMembersDirectoryView.vue'),
    meta: { requiresGuest: false, organizationSlug: true }
  },
  {
    path: '/:organizationSlug/clubs/:clubId/records',
    name: 'SscClubTeamRecords',
    component: () => import('../views/SstcClubTeamRecordsView.vue'),
    meta: { requiresGuest: false, organizationSlug: true }
  },
  {
    path: '/:organizationSlug/clubs',
    name: 'OrganizationClubSearch',
    component: () => import('../views/ClubSearchView.vue'),
    meta: { requiresGuest: false, organizationSlug: true }
  },
  {
    path: '/:organizationSlug/messages',
    name: 'OrganizationMessages',
    component: () => import('../views/admin/PlatformChatsView.vue'),
    meta: { conversaWorkspace: true,
      requiresAuth: true,
      organizationSlug: true,
      requiresRole: ['admin', 'support', 'super_admin', 'clinical_practice_assistant', 'schedule_manager', 'provider', 'provider_plus', 'staff', 'school_staff', 'intern', 'intern_plus', 'supervisor']
    }
  },
  {
    path: '/:organizationSlug/join',
    name: 'SscMemberApplication',
    component: () => import('../views/SstcMemberApplicationView.vue'),
    meta: { requiresGuest: false, organizationSlug: true }
  },
  {
    path: '/:organizationSlug/verify-club-manager-email',
    name: 'OrganizationVerifyClubManagerEmail',
    component: () => import('../views/VerifyClubManagerEmailView.vue'),
    meta: { requiresGuest: true, organizationSlug: true }
  },
  {
    path: '/:organizationSlug/upload',
    name: 'ReferralUpload',
    component: () => import('../components/school/ReferralUpload.vue'),
    meta: { organizationSlug: true }
  },
  // Legacy office kiosk login URL → unified /kiosk entry (office tab)
  {
    path: '/kiosk/login',
    name: 'KioskLogin',
    redirect: (to) => ({ path: '/kiosk', query: { ...to.query, mode: 'office' } })
  },
  // Kiosk app (authenticated kiosk users – agency/location selector, then KioskView)
  {
    path: '/kiosk/app',
    name: 'KioskApp',
    component: () => import('../views/KioskAppView.vue'),
    meta: { requiresAuth: true, requiresRole: 'kiosk' }
  },
  // Public kiosk (no auth – backward compatibility)
  {
    path: '/kiosk/:locationId',
    name: 'Kiosk',
    component: () => import('../views/KioskView.vue'),
    meta: { requiresGuest: false }
  },
  { path: '/office-support/:id', name: 'OfficeSupportMessage', component: () => import('../views/OfficeSupportMessageView.vue'), meta: { requiresAuth: true } },
  { path: '/office-booking/:locationId', name: 'OfficeSelfBooking', component: () => import('../views/OfficeSelfBookingView.vue'), meta: { requiresAuth: true } },
  // Client check-in and office directory (public lobby)
  { path: '/office-kiosk', name: 'OfficeKiosk', component: () => import('../views/OfficeKioskEntryView.vue'), meta: { requiresGuest: false } },
  {
    path: '/kiosk-welcome/:locationId',
    name: 'KioskWelcome',
    component: () => import('../views/OfficeKioskEntryView.vue'),
    meta: { requiresGuest: false }
  },
  {
    path: '/:organizationSlug/new_account/:token',
    name: 'NewAccount',
    component: () => import('../views/InitialSetupView.vue'),
    meta: { requiresGuest: true, organizationSlug: true }
  },
  {
    path: '/:organizationSlug/passwordless-login/:token',
    name: 'OrganizationPasswordlessTokenLogin',
    component: () => import('../views/PasswordlessTokenLoginView.vue'),
    meta: { requiresGuest: true, organizationSlug: true }
  },
  {
    path: '/:organizationSlug/reset-password/:token',
    name: 'OrganizationResetPassword',
    component: () => import('../views/ResetPasswordView.vue'),
    meta: { requiresGuest: true, organizationSlug: true }
  },
  {
    path: '/:organizationSlug/account-security',
    name: 'OrganizationAccountSecurity',
    component: () => import('../components/AccountSecurityPanel.vue'),
    meta: { requiresAuth: true, organizationSlug: true, accountSecurity: true }
  },
  {
    path: '/:organizationSlug/change-password',
    name: 'OrganizationChangePassword',
    component: () => import('../views/ChangePasswordView.vue'),
    meta: { requiresAuth: true, organizationSlug: true, accountSecurity: true }
  },
  {
    path: '/:organizationSlug/join/supervision/:sessionId',
    name: 'OrganizationJoinSupervision',
    component: () => import('../views/MeetingJoinEntry.vue'),
    meta: { requiresGuest: false, organizationSlug: true }
  },
  {
    path: '/:organizationSlug/supervision/agreements',
    name: 'OrganizationSupervisionAgreements',
    component: () => import('../views/supervision/MySupervisionAgreementsView.vue'),
    meta: { requiresAuth: true, organizationSlug: true }
  },
  {
    path: '/:organizationSlug/supervision/sessions/:sessionId/presentation',
    name: 'OrganizationSupervisionPresentation',
    component: () => import('../views/supervision/SupervisionPresentationBuilderView.vue'),
    meta: { requiresAuth: true, organizationSlug: true }
  },
  {
    path: '/:organizationSlug/join/team-meeting/:eventId',
    name: 'OrganizationJoinTeamMeeting',
    component: () => import('../views/MeetingJoinEntry.vue'),
    // Match supervision join: allow the view to hydrate session / redirect to login
    // with ?redirect= so email & calendar app links do not force a hard logout loop.
    meta: { requiresGuest: false, organizationSlug: true }
  },
  {
    path: '/:organizationSlug/dashboard',
    name: 'OrganizationDashboard',
    component: () => import('../views/OrganizationDashboardView.vue'),
    meta: { companyDashboard: true, requiresAuth: true, organizationSlug: true }
  },
  {
    path: '/:organizationSlug/client-dashboard',
    name: 'OrganizationPractitionerClientDashboard',
    component: () => import('../views/PractitionerClientDashboardView.vue'),
    meta: { requiresAuth: true, organizationSlug: true, requiresRole: ['client_guardian', 'client', 'admin', 'super_admin', 'support'] }
  },
  {
    path: '/:organizationSlug/my_club_dashboard',
    name: 'OrganizationMyClubDashboard',
    component: () => import('../views/SummitStatsDashboardView.vue'),
    meta: { requiresAuth: true, organizationSlug: true }
  },
  // Must be registered before public `/:organizationSlug/bookclub`; otherwise `/admin/book-club` is parsed as
  // organizationSlug "admin" and loads the public reader page (wrong API → "Book Club not found").
  {
    path: '/admin/book-club',
    name: 'AdminBookClubManagementUnscoped',
    component: () => import('../views/admin/BookClubManagementView.vue'),
    meta: { requiresAuth: true }
  },
  {
    path: '/admin/bookclub',
    redirect: '/admin/book-club'
  },
  {
    path: '/:organizationSlug/bookclub',
    name: 'OrganizationBookClubPublic',
    component: () => import('../views/BookClubPublicView.vue'),
    meta: { requiresGuest: false, organizationSlug: true }
  },
  {
    path: '/:organizationSlug/book-club',
    redirect: (to) => ({ path: `/${to.params.organizationSlug}/bookclub`, query: to.query, hash: to.hash })
  },
  {
    path: '/provider-mobile',
    name: 'ProviderMobileLegacy',
    redirect: () => {
      const slug = getDefaultOrganizationSlug();
      return slug ? `/${slug}/provider-mobile` : '/dashboard';
    },
    meta: { requiresAuth: true }
  },
  {
    path: '/:organizationSlug/provider-mobile',
    component: () => import('../views/provider/ProviderMobileShellView.vue'),
    meta: { requiresAuth: true, organizationSlug: true, requiresProviderMobileAccess: true },
    children: [
      {
        path: '',
        name: 'OrganizationProviderMobile',
        redirect: (to) => `/${to.params.organizationSlug}/provider-mobile/schedule`,
        meta: { requiresAuth: true, organizationSlug: true, requiresProviderMobileAccess: true }
      },
      {
        path: 'schedule',
        name: 'OrganizationProviderMobileSchedule',
        component: () => import('../views/provider/ProviderMobileScheduleView.vue'),
        meta: { requiresAuth: true, organizationSlug: true, requiresProviderMobileAccess: true }
      },
      {
        path: 'payroll',
        name: 'OrganizationProviderMobilePayroll',
        component: () => import('../views/provider/ProviderMobilePayrollView.vue'),
        meta: { requiresAuth: true, organizationSlug: true, requiresProviderMobileAccess: true }
      },
      {
        path: 'note-aid',
        name: 'OrganizationProviderMobileNoteAid',
        component: () => import('../views/provider/ProviderMobileNoteAidView.vue'),
        meta: { requiresAuth: true, organizationSlug: true, requiresProviderMobileAccess: true }
      },
      {
        path: 'communications',
        name: 'OrganizationProviderMobileCommunications',
        component: () => import('../views/provider/ProviderMobileCommunicationsView.vue'),
        meta: { requiresAuth: true, organizationSlug: true, requiresProviderMobileAccess: true }
      }
    ]
  },
  {
    path: '/:organizationSlug/provider/kiosk-questionnaires',
    name: 'OrganizationProviderKioskQuestionnaires',
    component: () => import('../views/provider/ProviderKioskQuestionnairesView.vue'),
    meta: {
      requiresAuth: true,
      requiresRole: ['provider', 'provider_plus', 'intern', 'supervisor', 'clinical_practice_assistant'],
      organizationSlug: true
    }
  },
  {
    path: '/:organizationSlug/operations-dashboard',
    name: 'OrganizationOperationsDashboard',
    component: () => import('../views/ProviderPlusDashboardView.vue'),
    meta: { requiresAuth: true, requiresRole: [...PROVIDER_PLUS_EXPERIENCE_ROLES, 'admin', 'super_admin'], organizationSlug: true }
  },
  {
    path: '/:organizationSlug/provider-plus-dashboard',
    name: 'OrganizationProviderPlusDashboardLegacy',
    redirect: (to) => `/${to.params.organizationSlug}/operations-dashboard`,
    meta: { requiresAuth: true, requiresRole: [...PROVIDER_PLUS_EXPERIENCE_ROLES, 'admin', 'super_admin'], organizationSlug: true }
  },
  {
    path: '/:organizationSlug/providers/:providerUserId',
    name: 'OrganizationSchoolProviderProfile',
    component: () => import('../views/school/ProviderSchoolProfileView.vue'),
    meta: { requiresAuth: true, organizationSlug: true, requiresRole: ['school_staff', 'provider', 'admin', 'support', 'super_admin', 'clinical_practice_assistant', 'provider_plus'] }
  },
  {
    path: '/:organizationSlug/mydashboard',
    name: 'OrganizationMyDashboardLegacy',
    redirect: (to) => `/${to.params.organizationSlug}/dashboard`,
    meta: { requiresAuth: true, organizationSlug: true }
  },
  {
    path: '/:organizationSlug/challenges/:id',
    redirect: (to) => ({
      path: `/${to.params.organizationSlug}/season/${to.params.id}`,
      query: to.query,
      hash: to.hash
    })
  },
  {
    path: '/:organizationSlug/challenges',
    redirect: (to) => ({ path: `/${to.params.organizationSlug}/my_club_dashboard`, query: to.query, hash: to.hash })
  },
  {
    path: '/:organizationSlug/season/:id',
    name: 'OrganizationSeasonDashboard',
    component: () => import('../views/ChallengeDashboardView.vue'),
    meta: { requiresAuth: true, organizationSlug: true }
  },
  {
    path: '/:organizationSlug/season/:id/team/:teamId',
    name: 'OrganizationTeamDashboard',
    component: () => import('../views/ChallengeTeamDashboardView.vue'),
    meta: { requiresAuth: true, organizationSlug: true }
  },
  {
    path: '/:organizationSlug/season/:classId/draft',
    name: 'ChallengeDraftRoom',
    component: () => import('../components/challenge/ChallengeLiveDraft.vue'),
    meta: { requiresAuth: true, organizationSlug: true }
  },
  {
    path: '/:organizationSlug/home',
    name: 'OrganizationSummitHome',
    redirect: (to) => ({
      path: `/${to.params.organizationSlug}/my_club_dashboard`,
      query: to.query,
      hash: to.hash
    }),
    meta: { requiresAuth: true, organizationSlug: true }
  },
  {
    path: '/:organizationSlug/learning/classes/:classId',
    name: 'OrganizationLearningClassWorkspace',
    component: () => import('../views/learning/LearningClassWorkspaceView.vue'),
    meta: { requiresAuth: true, organizationSlug: true }
  },
  {
    path: '/:organizationSlug/class-presentation-builder',
    name: 'OrganizationClassPresentationTemplateStudio',
    component: () => import('../views/classroom/ClassPresentationBuilderView.vue'),
    meta: { requiresAuth: true, organizationSlug: true }
  },
  {
    path: '/:organizationSlug/class-presentation-builder/:eventId',
    name: 'OrganizationClassPresentationBuilder',
    component: () => import('../views/classroom/ClassPresentationBuilderView.vue'),
    meta: { requiresAuth: true, organizationSlug: true }
  },
  {
    path: '/:organizationSlug/class-presentation-dashboard/:eventId',
    name: 'OrganizationClassPresentationDashboard',
    component: () => import('../views/classroom/ClassPresentationDashboardView.vue'),
    meta: { requiresAuth: true, organizationSlug: true }
  },
  {
    path: '/:organizationSlug/in-person-tutoring-builder/:sessionId?',
    name: 'OrganizationInPersonTutoringBuilder',
    component: () => import('../views/tutoring/InPersonTutoringBuilderView.vue'),
    meta: { requiresAuth: true, organizationSlug: true }
  },
  {
    path: '/:organizationSlug/in-person-tutoring-session/:sessionId',
    name: 'OrganizationInPersonTutoringSession',
    component: () => import('../views/tutoring/InPersonTutoringSessionView.vue'),
    meta: { requiresAuth: true, organizationSlug: true }
  },
  {
    path: '/:organizationSlug/tutoring-session/:sessionId',
    name: 'OrganizationVirtualTutoringSession',
    component: () => import('../views/tutoring/VirtualTutoringSessionView.vue'),
    meta: { sessionHub:true, requiresAuth: true, organizationSlug: true }
  },
  {
    path: '/:organizationSlug/counseling',
    name: 'OrganizationCounselingLobby',
    component: () => import('../views/counseling/CounselingLobbyView.vue'),
    meta: { requiresAuth: true, organizationSlug: true }
  },
  {
    path: '/:organizationSlug/counseling/practice/:activityId',
    name: 'OrganizationActivityPractice',
    component: () => import('../views/counseling/ActivityPracticeView.vue'),
    meta: { requiresAuth: true, organizationSlug: true }
  },
  {
    path: '/:organizationSlug/counseling/session/:sessionId',
    name: 'OrganizationCounselingSession',
    component: () => import('../views/counseling/CounselingSessionView.vue'),
    meta: { requiresAuth: false, organizationSlug: true }
  },
  {
    path: '/:organizationSlug/counseling/join/:sessionId',
    name: 'OrganizationCounselingJoin',
    component: () => import('../views/counseling/CounselingSessionView.vue'),
    meta: { requiresAuth: false, organizationSlug: true }
  },
  {
    path: '/:organizationSlug/counseling/invite/:token',
    name: 'OrganizationCounselingInvite',
    component: () => import('../views/counseling/CounselingInviteView.vue'),
    meta: { requiresAuth: false, organizationSlug: true }
  },
  {
    path: '/:organizationSlug/guardian',
    name: 'OrganizationGuardianPortal',
    component: () => import('../views/guardian/GuardianPortalView.vue'),
    meta: { requiresAuth: true, requiresRole: ['client_guardian', 'client'], organizationSlug: true }
  },
  {
    path: '/:organizationSlug/guardian/skill-builders/event/:eventId',
    name: 'OrganizationGuardianSkillBuilderEvent',
    component: () => import('../views/guardian/GuardianSkillBuildersEventView.vue'),
    meta: { requiresAuth: true, requiresRole: 'client_guardian', organizationSlug: true }
  },
  {
    path: '/:organizationSlug/guardian/program-event/:eventId',
    name: 'OrganizationGuardianProgramEvent',
    component: () => import('../views/guardian/GuardianSkillBuildersEventView.vue'),
    meta: { requiresAuth: true, requiresRole: 'client_guardian', organizationSlug: true }
  },
  {
    path: '/:organizationSlug/guardian/waivers',
    name: 'OrganizationGuardianWaivers',
    component: () => import('../views/guardian/GuardianWaiversView.vue'),
    meta: { requiresAuth: true, requiresRole: 'client_guardian', organizationSlug: true }
  },
  // Slug-prefixed authenticated routes (branded portal)
  {
    path: '/:organizationSlug/notes-to-sign',
    redirect: to => ({ name: 'OrganizationNoteAid', params: to.params, query: { ...to.query, launchIntent: 'cosign' }, hash: to.hash })
  },
  {
    path: '/:organizationSlug/note-aid',
    name: 'OrganizationNoteAid',
    // Note Workspace now runs the Clinical Director Agent note generator.
    component: () => import('../views/admin/ClinicalNoteGeneratorView.vue'),
    meta: {
      requiresAuth: true,
      requiresRole: NOTE_AID_EMPLOYEE_ROLES,
      organizationSlug: true
    }
  },
  {
    path: '/:organizationSlug/therapy-notes-generator',
    name: 'OrganizationTherapyNotesGenerator',
    component: () => import('../views/TherapyNotesGeneratorView.vue'),
    meta: { requiresAuth: true, requiresRole: NOTE_AID_EMPLOYEE_ROLES, organizationSlug: true }
  },
  {
    path: '/:organizationSlug/admin/note-aid',
    redirect: (to) => ({
      path: `/${to.params.organizationSlug}/note-aid`,
      query: to.query,
      hash: to.hash
    }),
    meta: {
      requiresAuth: true,
      requiresRole: NOTE_AID_EMPLOYEE_ROLES,
      organizationSlug: true
    }
  },
  {
    path: '/:organizationSlug/admin/session-recording',
    name: 'OrganizationSessionRecording',
    component: () => import('../views/admin/SessionRecordingView.vue'),
    meta: {
      requiresAuth: true,
      requiresRole: SESSION_RECORDING_ROUTE_ROLES,
      organizationSlug: true
    }
  },
  {
    path: '/:organizationSlug/admin/diagnosis-review',
    name: 'DiagnosisReview',
    component: () => import('../views/admin/DiagnosisReview.vue'),
    meta: { requiresAuth: true, organizationSlug: true, requiresRole: ['admin','agency_admin','super_admin','provider','provider_plus','supervisor','intern','intern_plus','clinical_practice_assistant'] }
  },
  {
    path: '/:organizationSlug/admin/medical-billing',
    name: 'OrganizationMedicalBilling',
    component: () => import('../views/admin/BillingWorkspaceView.vue'),
    meta: { requiresAuth: true, requiresBillingWorkspace: true, organizationSlug: true }
  },
  {
    path: '/admin/medical-billing',
    name: 'BillingWorkspace',
    component: () => import('../views/admin/BillingWorkspaceView.vue'),
    meta: { requiresAuth: true, requiresBillingWorkspace: true }
  },
  {
    path: '/:organizationSlug/preferences',
    name: 'OrganizationPreferences',
    redirect: (to) => `/${to.params.organizationSlug}/dashboard?tab=my&my=preferences`,
    meta: { requiresAuth: true, organizationSlug: true }
  },
  {
    path: '/:organizationSlug/credentials',
    name: 'OrganizationCredentials',
    redirect: (to) => `/${to.params.organizationSlug}/dashboard?tab=my&my=credentials`,
    meta: { requiresAuth: true, organizationSlug: true }
  },
  {
    path: '/:organizationSlug/buildings',
    component: () => import('../views/OfficeShellView.vue'),
    meta: { requiresAuth: true, requiresRole: SCHEDULE_HUB_ROLES, organizationSlug: true },
    children: [
      {
        path: '',
        name: 'OrganizationBuildings',
        redirect: (to) => `/${to.params.organizationSlug}/buildings/schedule`
      },
      {
        path: 'schedule',
        name: 'OrganizationBuildingsSchedule',
        component: () => import('../views/OfficeScheduleView.vue'),
        meta: { requiresAuth: true, organizationSlug: true }
      },
      {
        path: 'review',
        name: 'OrganizationBuildingsReview',
        component: () => import('../views/OfficeReviewView.vue'),
        meta: { requiresAuth: true, organizationSlug: true }
      },
      {
        path: 'settings',
        name: 'OrganizationBuildingsSettings',
        component: () => import('../views/OfficeSettingsView.vue'),
        meta: { requiresAuth: true, organizationSlug: true }
      }
    ]
  },
  // Redirect old office URLs (backward-compatible)
  {
    path: '/:organizationSlug/office',
    name: 'OrganizationOfficeLegacy',
    redirect: (to) => `/${to.params.organizationSlug}/buildings`,
    meta: { requiresAuth: true, organizationSlug: true }
  },
  {
    path: '/:organizationSlug/office/schedule',
    name: 'OrganizationOfficeScheduleLegacy2',
    redirect: (to) => `/${to.params.organizationSlug}/buildings/schedule`,
    meta: { requiresAuth: true, organizationSlug: true }
  },
  {
    path: '/:organizationSlug/office/settings',
    name: 'OrganizationOfficeSettingsLegacy2',
    redirect: (to) => `/${to.params.organizationSlug}/buildings/settings`,
    meta: { requiresAuth: true, organizationSlug: true }
  },
  {
    path: '/:organizationSlug/office/review',
    name: 'OrganizationOfficeReviewLegacy2',
    redirect: (to) => `/${to.params.organizationSlug}/buildings/review`,
    meta: { requiresAuth: true, organizationSlug: true }
  },
  {
    path: '/:organizationSlug/hire-orientation',
    name: 'OrganizationHireOrientation',
    component: () => import('../views/HireOrientationView.vue'),
    meta: { requiresAuth: true, organizationSlug: true }
  },
  {
    path: '/:organizationSlug/my-meetings',
    name: 'OrganizationMyMeetings',
    component: () => import('../views/MyMeetingsView.vue'),
    meta: { requiresAuth: true, organizationSlug: true }
  },
  {
    path: '/:organizationSlug/my-schedule',
    name: 'OrganizationMySchedule',
    redirect: myScheduleDestination,
    meta: { requiresAuth: true, organizationSlug: true }
  },
  {
    path: '/:organizationSlug/workforce-operations',
    name: 'OrganizationWorkforceOperations',
    component: () => import('../views/ScheduleHubView.vue'),
    meta: { requiresAuth: true, requiresRole: SCHEDULE_HUB_VIEW_ROLES, organizationSlug: true }
  },
  {
    path: '/:organizationSlug/school-operations',
    name: 'OrganizationSchoolOperations',
    component: () => import('../views/SchoolOperationsHubView.vue'),
    meta: { requiresAuth: true, requiresRole: SCHEDULE_HUB_ROLES, organizationSlug: true }
  },
  {
    path: '/:organizationSlug/auricwell-operations',
    name: 'OrganizationAuricWellOperations',
    component: () => import('../views/AuricWellOperationsHubView.vue'),
    meta: { requiresAuth: true, requiresRole: ['admin', 'super_admin'], organizationSlug: true }
  },
  {
    path: '/:organizationSlug/people-operations',
    name: 'OrganizationPeopleOperations',
    component: () => import('../views/PeopleOperationsHubView.vue'),
    meta: { requiresAuth: true, organizationSlug: true }
  },
  // Legacy redirect: /schedule → /workforce-operations
  {
    path: '/:organizationSlug/schedule',
    name: 'OrganizationScheduleHub',
    redirect: (to) => `/${to.params.organizationSlug}/workforce-operations`,
    meta: { requiresAuth: true, organizationSlug: true }
  },
  // Legacy redirect: /admin/caseload-hub (no sub-path) → /school-operations
  {
    path: '/:organizationSlug/admin/caseload-hub',
    name: 'OrganizationCaseloadHubIndex',
    redirect: (to) => `/${to.params.organizationSlug}/school-operations`,
    meta: { requiresAuth: true, organizationSlug: true }
  },
  {
    path: '/:organizationSlug/schedule/event-staffing',
    name: 'OrganizationEventStaffingRequests',
    component: () => import('../views/EventStaffingRequestsView.vue'),
    meta: { requiresAuth: true, requiresRole: SCHEDULE_HUB_ROLES, organizationSlug: true }
  },
  {
    path: '/:organizationSlug/schedule/staff',
    name: 'OrganizationStaffScheduleCompare',
    component: () => import('../views/StaffScheduleCompareView.vue'),
    meta: { requiresAuth: true, organizationSlug: true, requiresRole: STAFF_SCHEDULE_COMPARE_ROLES }
  },
  {
    path: '/:organizationSlug/schedule/board/:locationId',
    name: 'OrganizationOfficeScheduleBoard',
    component: () => import('../views/OfficeScheduleBoardView.vue'),
    meta: { requiresGuest: false, organizationSlug: true } // public (access-key protected via backend)
  },
  {
    path: '/:organizationSlug/module/:id',
    name: 'OrganizationModule',
    component: () => import('../views/ModuleView.vue'),
    meta: { requiresAuth: true, blockPendingUsers: true, organizationSlug: true }
  },
  {
    path: '/:organizationSlug/tracks',
    name: 'OrganizationTracks',
    redirect: (to) => `/${to.params.organizationSlug}/my-learning`
  },
  {
    path: '/:organizationSlug/my-learning',
    name: 'OrganizationMyLearning',
    component: () => import('../views/MyLearningView.vue'),
    meta: { requiresAuth: true, requiresCapability: 'canViewTraining', organizationSlug: true }
  },
  {
    path: '/:organizationSlug/clinical-forms',
    alias: '/:organizationSlug/safety-plans',
    name: 'OrganizationSafetyPlans',
    component: () => import('../views/SafetyPlansView.vue'),
    meta: { requiresAuth: true, requiresCapability: 'canViewLibrary', organizationSlug: true }
  },
  {
    path: '/clinical-forms',
    alias: '/safety-plans',
    name: 'SafetyPlans',
    component: () => import('../views/SafetyPlansView.vue'),
    meta: { requiresAuth: true, requiresCapability: 'canViewLibrary' }
  },
  {
    path: '/:organizationSlug/outcome-measures',
    name: 'OrganizationOutcomeMeasures',
    component: () => import('../views/OutcomeMeasuresView.vue'),
    meta: { requiresAuth: true, requiresCapability: 'canViewLibrary', organizationSlug: true }
  },
  {
    path: '/outcome-measures',
    name: 'OutcomeMeasures',
    component: () => import('../views/OutcomeMeasuresView.vue'),
    meta: { requiresAuth: true, requiresCapability: 'canViewLibrary' }
  },
  {
    path: '/:organizationSlug/library',
    name: 'OrganizationLibrary',
    component: () => import('../views/LibraryView.vue'),
    meta: { requiresAuth: true, requiresCapability: 'canViewLibrary', organizationSlug: true }
  },
  {
    path: '/:organizationSlug/library/resources/:resourceId',
    name: 'OrganizationLibraryResource',
    component: () => import('../views/LibraryView.vue'),
    meta: { requiresAuth: true, requiresCapability: 'canViewLibrary', organizationSlug: true }
  },
  {
    path: '/library',
    name: 'Library',
    component: () => import('../views/LibraryView.vue'),
    meta: { requiresAuth: true, requiresCapability: 'canViewLibrary' }
  },
  {
    path: '/:organizationSlug/training-focuses/:id',
    name: 'OrganizationTrainingFocusLaunch',
    redirect: (to) => ({
      path: `/${to.params.organizationSlug}/my-learning`,
      query: { focusId: to.params.id }
    })
  },
  {
    path: '/:organizationSlug/tasks',
    name: 'OrganizationTasks',
    component: () => import('../views/TasksView.vue'),
    meta: { requiresAuth: true, organizationSlug: true }
  },
  {
    path: '/:organizationSlug/tasks/projects/:projectId',
    name: 'OrganizationTaskProject',
    component: () => import('../views/ProjectWorkspaceView.vue'),
    meta: { requiresAuth: true, organizationSlug: true }
  },
  {
    path: '/:organizationSlug/tasks/lists/:listId',
    name: 'OrganizationSharedListWorkspace',
    component: () => import('../views/SharedListWorkspaceView.vue'),
    meta: { requiresAuth: true, organizationSlug: true }
  },
  {
    path: '/:organizationSlug/tasks/documents/:taskId/sign',
    name: 'OrganizationDocumentSigning',
    component: () => import('../views/DocumentSigningView.vue'),
    meta: { requiresAuth: true, requiresCapability: 'canSignDocuments', organizationSlug: true }
  },
  {
    path: '/:organizationSlug/tasks/documents/:taskId/review',
    name: 'OrganizationDocumentReview',
    component: () => import('../views/DocumentSigningView.vue'),
    meta: { requiresAuth: true, requiresCapability: 'canSignDocuments', organizationSlug: true }
  },
  {
    path: '/:organizationSlug/tasks/documents/:taskId/print',
    name: 'OrganizationDocumentPrint',
    component: () => import('../views/LetterPrintView.vue'),
    meta: { requiresAuth: true, requiresCapability: 'canSignDocuments', organizationSlug: true }
  },
  {
    path: '/:organizationSlug/onboarding',
    name: 'OrganizationOnboardingChecklist',
    component: () => import('../views/OnboardingChecklistView.vue'),
    meta: { requiresAuth: true, organizationSlug: true }
  },
  {
    path: '/:organizationSlug/account-info',
    name: 'OrganizationAccountInfo',
    redirect: (to) => `/${to.params.organizationSlug}/dashboard?tab=my&my=account`,
    meta: { requiresAuth: true, organizationSlug: true }
  },
  {
    path: '/:organizationSlug/on-demand-training',
    name: 'OrganizationOnDemandTrainingLibrary',
    redirect: (to) => ({ path: `/${to.params.organizationSlug}/my-learning`, query: { learning: 'on-demand' } })
  },
  {
    path: '/:organizationSlug/on-demand-training/modules/:id',
    name: 'OrganizationOnDemandModuleView',
    component: () => import('../components/on-demand/OnDemandModuleViewer.vue'),
    meta: { requiresAuth: true, requiresApprovedEmployee: true, requiresCapability: 'canViewTraining', organizationSlug: true }
  },
  // Slug-prefixed admin routes
  {
    path: '/:organizationSlug/club_manager_dashboard',
    name: 'OrganizationClubManagerDashboard',
    component: () => import('../views/admin/AdminDashboard.vue'),
    meta: { requiresAuth: true, requiresRole: ['club_manager', 'assistant_manager'], organizationSlug: true }
  },
  {
    path: '/:organizationSlug/admin',
    name: 'OrganizationAdminDashboard',
    component: () => import('../views/admin/AdminDashboard.vue'),
    meta: { companyDashboard: true, requiresAuth: true, requiresRole: ['admin', 'support', 'super_admin', 'club_manager', 'provider_plus', 'clinical_practice_assistant'], organizationSlug: true }
  },
  {
    path: '/:organizationSlug/admin-dashboard',
    name: 'OrganizationTenantAdminDashboard',
    component: () => import('../views/admin/TenantAdminDashboard.vue'),
    meta: { 
      requiresAuth: true,
      requiresRole: ['admin', 'support', 'super_admin', 'club_manager', 'provider_plus', 'clinical_practice_assistant'], 
      organizationSlug: true 
    }
  },
  {
    path: '/admin-dashboard',
    name: 'TenantAdminDashboard',
    component: () => import('../views/admin/AdminDashboardBetaRouter.vue'),
    meta: {
      requiresAuth: true,
      requiresRole: ['admin', 'support', 'super_admin', 'club_manager', 'provider_plus', 'clinical_practice_assistant'],
      platformCommandCenter: true
    }
  },
  {
    path: '/:organizationSlug/admin/modules',
    name: 'OrganizationModuleManager',
    component: () => import('../views/admin/ModuleManager.vue'),
    meta: { requiresAuth: true, requiresRole: ['admin', 'support'], requiresCapability: 'canViewTraining', organizationSlug: true }
  },
  {
    path: '/:organizationSlug/admin/checklist-items',
    name: 'OrganizationChecklistItems',
    component: () => import('../views/admin/ChecklistItemsView.vue'),
    meta: { requiresAuth: true, requiresRole: ['admin', 'support'], organizationSlug: true }
  },
  {
    path: '/:organizationSlug/admin/modules/studio',
    name: 'PlotlineTrainingStudio',
    component: () => import('../views/admin/PlotlineTrainingStudioView.vue'),
    meta: { requiresAuth: true, requiresRole: ['admin', 'support'], requiresCapability: 'canViewTraining', organizationSlug: true }
  },
  {
    path: '/:organizationSlug/training',
    name: 'PlotlineTeamTraining',
    component: () => import('../views/admin/PlotlineTrainingStudioView.vue'),
    meta: { requiresAuth: true, requiresCapability: 'canViewTraining', organizationSlug: true, plotlineTeamTraining: true }
  },
  {
    path: '/:organizationSlug/admin/workplace-handbook',
    name: 'PlotlineHandbookEditor',
    component: () => import('../views/admin/PlotlineHandbookView.vue'),
    meta: { requiresAuth: true, requiresRole: ['admin', 'support'], organizationSlug: true }
  },
  {
    path: '/:organizationSlug/admin/modules/:id/builder',
    name: 'OrganizationCourseBuilder',
    component: () => import('../views/admin/CourseBuilderView.vue'),
    meta: { requiresAuth: true, requiresRole: ['admin', 'support'], requiresCapability: 'canViewTraining', organizationSlug: true }
  },
  {
    path: '/:organizationSlug/admin/modules/:id/content-editor',
    name: 'OrganizationModuleContentEditor',
    redirect: (to) => ({
      name: 'OrganizationCourseBuilder',
      params: { organizationSlug: to.params.organizationSlug, id: to.params.id }
    })
  },
  {
    path: '/:organizationSlug/admin/digital-forms',
    name: 'OrganizationDigitalForms',
    component: () => import('../views/admin/IntakeLinksView.vue'),
    meta: { requiresAuth: true, requiresRole: ['admin', 'support', 'staff', 'super_admin'], organizationSlug: true }
  },
  {
    path: '/:organizationSlug/admin/surveys',
    name: 'OrganizationSurveyBuilder',
    component: () => import('../views/admin/SurveyBuilderView.vue'),
    meta: { requiresAuth: true, requiresRole: ['admin', 'support', 'staff', 'super_admin', 'provider_plus', 'club_manager'], organizationSlug: true }
  },
  {
    path: '/:organizationSlug/admin/book-club',
    name: 'OrganizationBookClubManagement',
    component: () => import('../views/admin/BookClubManagementView.vue'),
    meta: { requiresAuth: true, organizationSlug: true }
  },
  {
    path: '/:organizationSlug/admin/company-events',
    name: 'OrganizationCompanyEvents',
    component: () => import('../views/admin/CompanyEventsView.vue'),
    meta: {
      requiresAuth: true,
      requiresRole: ['admin', 'support', 'staff', 'super_admin', 'provider_plus', 'club_manager', 'provider', 'intern', 'intern_plus', 'clinical_practice_assistant', 'supervisor', 'schedule_manager'],
      organizationSlug: true
    }
  },
  {
    path: '/:organizationSlug/admin/admin-meetings',
    name: 'OrganizationAdminMeetingsLog',
    component: () => import('../views/admin/AdminMeetingsLogView.vue'),
    meta: {
      requiresAuth: true,
      requiresRole: ['admin', 'support', 'staff', 'super_admin', 'provider_plus', 'assistant_admin', 'clinical_practice_assistant'],
      organizationSlug: true
    }
  },
  {
    path: '/:organizationSlug/admin/facilitator-availability',
    name: 'OrganizationFacilitatorAvailability',
    component: () => import('../views/admin/FacilitatorAvailabilityView.vue'),
    meta: { requiresAuth: true, requiresRole: ['admin', 'support', 'staff', 'super_admin'], organizationSlug: true }
  },
  {
    path: '/:organizationSlug/facilitator-availability/:requestId',
    name: 'OrganizationFacilitatorAvailabilityForm',
    component: () => import('../views/FacilitatorAvailabilityFormView.vue'),
    meta: { requiresAuth: true, organizationSlug: true }
  },
  {
    path: '/:organizationSlug/admin/surveys/:id/results',
    name: 'OrganizationSurveyResults',
    component: () => import('../views/admin/SurveyResultsView.vue'),
    meta: { requiresAuth: true, requiresRole: ['admin', 'support', 'staff', 'super_admin', 'provider_plus', 'club_manager'], organizationSlug: true }
  },
  {
    path: '/:organizationSlug/admin/intake-links',
    redirect: (to) => ({ path: `/${to.params.organizationSlug}/admin/digital-forms` })
  },
  {
    path: '/:organizationSlug/guardian-contacts/:guardianId',
    name: 'OrganizationGuardianContact',
    component: () => import('../views/GuardianContactView.vue'),
    meta: { requiresAuth: true, organizationSlug: true }
  },
  {
    path: '/guardian-contacts/:guardianId',
    name: 'GuardianContact',
    component: () => import('../views/GuardianContactView.vue'),
    meta: { requiresAuth: true }
  },
  {
    path: '/:organizationSlug/admin/users/:userId',
    name: 'OrganizationUserProfile',
    component: () => import('../views/admin/UserProfileView.vue'),
    meta: {
      requiresAuth: true,
      requiresRole: ['admin', 'super_admin', 'support', 'club_manager', 'clinical_practice_assistant'],
      organizationSlug: true
    }
  },
  {
    path: '/:organizationSlug/admin/users',
    name: 'OrganizationUserManager',
    component: () => import('../views/admin/UserManager.vue'),
    meta: {
      requiresAuth: true,
      requiresRole: ['admin', 'super_admin', 'club_manager', 'clinical_practice_assistant'],
      organizationSlug: true
    }
  },
  {
    path: '/:organizationSlug/admin/announcements',
    name: 'OrganizationAnnouncementsHub',
    component: () => import('../views/admin/AnnouncementsHubView.vue'),
    meta: {
      requiresAuth: true,
      requiresRole: ['admin', 'support', 'super_admin', 'staff', 'club_manager', 'clinical_practice_assistant'],
      organizationSlug: true
    }
  },
  {
    path: '/:organizationSlug/admin/guardians',
    name: 'OrganizationGuardiansManagement',
    component: () => import('../views/admin/GuardiansView.vue'),
    meta: { requiresAuth: true, requiresRole: ['admin', 'support'], organizationSlug: true }
  },
  {
    path: '/:organizationSlug/admin/clients/:clientId(\\d+)',
    name: 'OrganizationClientProfile',
    component: () => import('../views/admin/ClientProfileView.vue'),
    meta: { requiresAuth: true, requiresRole: CLIENT_RECORD_ROLES, organizationSlug: true }
  },
  {
    path: '/:organizationSlug/admin/clients',
    name: 'OrganizationClientManagement',
    component: () => import('../views/admin/ClientManagementView.vue'),
    meta: { requiresAuth: true, requiresRole: CLIENT_RECORD_ROLES, organizationSlug: true }
  },
  {
    path: '/:organizationSlug/admin/office-hub',
    name: 'OrganizationOfficeHub',
    component: () => import('../views/admin/OfficeHubView.vue'),
    meta: {
      requiresAuth: true,
      requiresRole: ['admin', 'support', 'staff', 'super_admin', 'provider_plus', 'clinical_practice_assistant'],
      allowSubCoordinator: true,
      organizationSlug: true
    }
  },
  {
    path: '/:organizationSlug/admin/office-clients',
    name: 'OrganizationOfficeClients',
    component: () => import('../views/admin/OfficeClientsView.vue'),
    meta: {
      requiresAuth: true,
      requiresRole: ['admin', 'support', 'staff', 'super_admin', 'provider_plus', 'clinical_practice_assistant'],
      allowSubCoordinator: true,
      organizationSlug: true
    }
  },
  {
    path: '/:organizationSlug/admin/referral-directory',
    name: 'OrganizationReferralDirectory',
    component: () => import('../views/admin/ReferralDirectoryView.vue'),
    meta: { requiresAuth: true, requiresRole: ['admin', 'support', 'staff', 'provider', 'provider_plus', 'super_admin'], organizationSlug: true }
  },
  {
    path: '/:organizationSlug/admin/clinical-note-generator',
    name: 'OrganizationClinicalNoteGenerator',
    redirect: (to) => `/${to.params.organizationSlug}/note-aid`,
    meta: {
      requiresAuth: true,
      requiresRole: NOTE_AID_EMPLOYEE_ROLES,
      organizationSlug: true
    }
  },
  {
    path: '/:organizationSlug/admin/schools/import',
    name: 'OrganizationSchoolContactsImport',
    component: () => import('../views/admin/SchoolContactsImportView.vue'),
    meta: { requiresAuth: true, requiresRole: ['admin', 'support'], organizationSlug: true }
  },
  {
    path: '/:organizationSlug/admin/school-contact-plans',
    name: 'OrganizationSchoolContactPlans',
    component: () => import('../views/admin/SchoolContactPlansView.vue'),
    meta: { requiresAuth: true, requiresRole: ['admin', 'super_admin'], organizationSlug: true }
  },
  {
    path: '/:organizationSlug/admin/schools/overview',
    name: 'OrganizationSchoolOverviewDashboard',
    component: () => import('../views/admin/SchoolOverviewDashboard.vue'),
    meta: {
      requiresAuth: true,
      requiresRole: ['admin', 'support', 'staff', 'super_admin', 'provider_plus', 'clinical_practice_assistant'],
      allowSubCoordinator: true,
      organizationSlug: true
    }
  },
  {
    path: '/:organizationSlug/admin/school-reinit/:schoolOrganizationId',
    name: 'OrganizationSchoolReinitAdmin',
    component: () => import('../views/admin/SchoolReinitAdminView.vue'),
    meta: {
      requiresAuth: true,
      requiresRole: ['admin', 'support', 'staff', 'super_admin', 'provider_plus', 'clinical_practice_assistant'],
      allowSubCoordinator: true,
      organizationSlug: true
    }
  },
  {
    path: '/:organizationSlug/admin/school-portals',
    name: 'OrganizationSchoolPortals',
    component: () => import('../views/admin/SchoolOverviewDashboard.vue'),
    meta: {
      requiresAuth: true,
      requiresRole: ['admin', 'support', 'staff', 'super_admin', 'provider_plus', 'clinical_practice_assistant'],
      allowSubCoordinator: true,
      organizationSlug: true
    }
  },
  {
    path: '/:organizationSlug/admin/school-portals-hub',
    name: 'OrganizationSchoolPortalsHub',
    component: () => import('../views/admin/SchoolPortalsHubView.vue'),
    meta: {
      requiresAuth: true,
      requiresRole: ['admin', 'support', 'staff', 'super_admin', 'provider_plus', 'clinical_practice_assistant'],
      allowSubCoordinator: true,
      organizationSlug: true
    }
  },
  {
    path: '/:organizationSlug/admin/provider-year-update',
    name: 'OrganizationProviderYearUpdateAdmin',
    component: () => import('../views/admin/ProviderYearUpdateAdminView.vue'),
    meta: {
      requiresAuth: true,
      requiresRole: ['admin', 'support', 'staff', 'super_admin', 'provider_plus', 'clinical_practice_assistant'],
      allowSubCoordinator: true,
      organizationSlug: true
    }
  },

  {
    path: '/:organizationSlug/workplace-handbook',
    name: 'OrganizationWorkplaceHandbook',
    component: () => import('../views/WorkplaceHandbookView.vue'),
    meta: { requiresAuth: true, organizationSlug: true }
  },
  {
    path: '/:organizationSlug/admin/document-library',
    name: 'OrganizationWorkplaceDocumentLibrary',
    component: () => import('../views/admin/WorkplaceDocumentLibraryView.vue'),
    meta: { requiresAuth: true, requiresRole: ['admin', 'support', 'super_admin'], organizationSlug: true }
  },
  {
    path: '/:organizationSlug/admin/provider-update',
    name: 'OrganizationProviderUpdateAdmin',
    component: () => import('../views/admin/ProviderUpdateAdminView.vue'),
    meta: {
      requiresAuth: true,
      requiresRole: ['admin', 'support', 'staff', 'super_admin', 'provider_plus', 'clinical_practice_assistant'],
      allowSubCoordinator: true,
      organizationSlug: true
    }
  },
  {
    path: '/:organizationSlug/admin/school-reports',
    name: 'OrganizationSchoolReports',
    component: () => import('../views/admin/SchoolReportsView.vue'),
    meta: {
      requiresAuth: true,
      requiresRole: ['admin', 'support', 'staff', 'super_admin', 'provider_plus', 'clinical_practice_assistant'],
      allowSubCoordinator: true,
      organizationSlug: true
    }
  },
  {
    path: '/:organizationSlug/admin/unfinished-digital-forms',
    name: 'OrganizationUnfinishedDigitalForms',
    component: () => import('../views/admin/UnfinishedDigitalFormsView.vue'),
    meta: {
      requiresAuth: true,
      requiresRole: ['admin', 'support', 'staff', 'super_admin', 'provider_plus', 'clinical_practice_assistant'],
      allowSubCoordinator: true,
      organizationSlug: true
    }
  },
  {
    path: '/:organizationSlug/admin/school-onboarding',
    name: 'OrganizationSchoolOnboardingAdmin',
    component: () => import('../views/admin/SchoolOnboardingAdminView.vue'),
    meta: {
      requiresAuth: true,
      requiresRole: ['admin', 'support', 'staff', 'super_admin', 'provider_plus', 'clinical_practice_assistant'],
      allowSubCoordinator: true,
      organizationSlug: true
    }
  },
  {
    path: '/:organizationSlug/client-exchange',
    name: 'OrganizationClientExchange',
    component: () => import('../views/ClientExchangeView.vue'),
    meta: {
      requiresAuth: true,
      requiresRole: CLIENT_EXCHANGE_ROLES,
      allowSubCoordinator: true,
      organizationSlug: true
    }
  },
  {
    path: '/:organizationSlug/admin/office-intake-queue',
    name: 'OrganizationOfficeIntakeQueue',
    component: () => import('../views/admin/OfficeIntakeQueueView.vue'),
    meta: {
      requiresAuth: true,
      requiresRole: ['admin', 'support', 'staff', 'super_admin', 'provider_plus', 'clinical_practice_assistant'],
      allowSubCoordinator: true,
      organizationSlug: true
    }
  },
  {
    path: '/:organizationSlug/office-intake',
    name: 'OrganizationPublicOfficeIntake',
    component: () => import('../views/public/PublicOfficeIntakeView.vue'),
    meta: { requiresGuest: false }
  },
  {
    path: '/:organizationSlug/join-intake',
    name: 'OrganizationAdaptiveJoinAlt',
    component: () => import('../views/public/AdaptiveJoinHubView.vue'),
    meta: { requiresGuest: false, hideNav: true, organizationSlug: true }
  },
  {
    path: '/:organizationSlug/admin/materials-requests',
    name: 'OrganizationMaterialsRequests',
    component: () => import('../views/admin/MaterialsRequestsView.vue'),
    meta: { requiresAuth: true, requiresRole: SCHEDULE_HUB_ROLES, organizationSlug: true }
  },
  {
    path: '/:organizationSlug/admin/caseload-hub/schools-staff',
    name: 'OrganizationCaseloadHubSchoolsStaff',
    component: () => import('../views/admin/caseload-hub/CaseloadHubSchoolsStaffView.vue'),
    meta: {
      requiresAuth: true,
      requiresRole: [
        'admin',
        'support',
        'staff',
        'super_admin',
        'provider_plus',
        'provider',
        'clinical_practice_assistant',
        'schedule_manager',
        'supervisor'
      ],
      allowSubCoordinator: true,
      organizationSlug: true
    }
  },
  {
    path: '/:organizationSlug/admin/caseload-hub/events',
    name: 'OrganizationCaseloadHubEvents',
    component: () => import('../views/admin/caseload-hub/CaseloadHubEventsView.vue'),
    meta: {
      requiresAuth: true,
      requiresRole: [
        'admin',
        'support',
        'staff',
        'super_admin',
        'provider_plus',
        'provider',
        'clinical_practice_assistant'
      ],
      allowSubCoordinator: true,
      organizationSlug: true
    }
  },
  {
    path: '/:organizationSlug/admin/caseload-hub/calendar',
    name: 'OrganizationCaseloadHubCalendar',
    component: () => import('../views/admin/caseload-hub/CaseloadHubCalendarView.vue'),
    meta: {
      requiresAuth: true,
      requiresRole: [
        'admin',
        'support',
        'staff',
        'super_admin',
        'provider_plus',
        'provider',
        'clinical_practice_assistant'
      ],
      allowSubCoordinator: true,
      organizationSlug: true
    }
  },
  {
    path: '/:organizationSlug/admin/outreach-hub',
    name: 'OrganizationOutreachHub',
    component: () => import('../views/admin/OutreachHubView.vue'),
    meta: {
      requiresAuth: true,
      requiresCapability: 'canAccessOutreach',
      organizationSlug: true
    }
  },
  {
    path: '/:organizationSlug/admin/settings',
    name: 'OrganizationSettings',
    component: () => import('../views/admin/SettingsView.vue'),
    meta: { requiresAuth: true, requiresRole: ['admin', 'super_admin'], organizationSlug: true }
  },
  {
    path: '/:organizationSlug/admin/public-services',
    name: 'OrganizationPublicServices',
    component: () => import('../views/admin/PublicServicesAdminView.vue'),
    meta: { requiresAuth: true, requiresRole: ['admin', 'support', 'super_admin'], organizationSlug: true }
  },
  {
    path: '/:organizationSlug/admin/session-packages',
    name: 'OrganizationSessionPackages',
    component: () => import('../views/admin/PractitionerPackagesAdminView.vue'),
    meta: { requiresAuth: true, requiresRole: ['admin', 'support', 'super_admin'], organizationSlug: true }
  },
  {
    path: '/:organizationSlug/admin/business-account',
    name: 'OrganizationBusinessAccount',
    component: () => import('../views/admin/IndependentBusinessAccountView.vue'),
    meta: { allowIndependentPracticeOwner: true, requiresAuth: true, requiresRole: ['admin', 'super_admin'], organizationSlug: true }
  },
  {
    path: '/:organizationSlug/admin/package-catalog',
    name: 'OrganizationPackageCatalog',
    component: () => import('../views/admin/PackageCatalogAdminView.vue'),
    meta: { allowIndependentPracticeOwner: true, requiresAuth: true, requiresRole: ['admin', 'support', 'super_admin'], organizationSlug: true }
  },
  {
    path: '/:organizationSlug/packet/:token',
    name: 'PublicPractitionerPacket',
    component: () => import('../views/public/PublicPractitionerPacketView.vue'),
    meta: { requiresGuest: false, organizationSlug: true, publicPacket: true }
  },
  {
    path: '/:organizationSlug/admin/club-settings',
    name: 'OrganizationClubSettings',
    component: () => import('../views/admin/ClubSettingsView.vue'),
    meta: { requiresAuth: true, requiresRole: ['admin', 'super_admin'], organizationSlug: true }
  },
  {
    path: '/:organizationSlug/club/settings',
    name: 'OrganizationClubSettingsScoped',
    component: () => import('../views/admin/ClubSettingsView.vue'),
    meta: { requiresAuth: true, organizationSlug: true }
  },
  {
    path: '/:organizationSlug/club/seasons',
    name: 'OrganizationClubSeasonManagement',
    component: () => import('../components/admin/ChallengeManagement.vue'),
    meta: { requiresAuth: true, organizationSlug: true }
  },
  {
    path: '/:organizationSlug/admin/communications',
    name: 'OrganizationCommunicationsHub',
    component: () => import('../views/admin/CommunicationsCenterView.vue'),
    meta: { conversaWorkspace: true,
      requiresAuth: true,
      requiresRole: ['admin', 'support', 'super_admin', 'clinical_practice_assistant', 'provider_plus'],
      organizationSlug: true
    }
  },
  {
    path: '/:organizationSlug/admin/email-settings',
    name: 'OrganizationAutomatedEmailSettings',
    component: () => import('../views/admin/AutomatedEmailSettingsView.vue'),
    meta: {
      requiresAuth: true,
      requiresRole: ['admin', 'super_admin'],
      organizationSlug: true
    }
  },
  {
    path: '/:organizationSlug/admin/communications/feed',
    name: 'OrganizationCommunicationsFeed',
    component: () => import('../views/admin/CommunicationsFeedView.vue'),
    meta: {
      requiresAuth: true,
      requiresRole: ['admin', 'support', 'super_admin', 'clinical_practice_assistant', 'schedule_manager', 'provider', 'staff'],
      organizationSlug: true
    }
  },
  {
    // Legacy SMS hub → unified Home (SMS channel + deep link)
    path: '/:organizationSlug/admin/communications/sms',
    name: 'OrganizationCommunicationsSms',
    redirect: (to) => ({
      path: `/${to.params.organizationSlug}/admin/communications`,
      query: {
        mode: 'home',
        channel: 'sms',
        ...(to.query.clientId ? { smsClientId: to.query.clientId } : {}),
        ...(to.query.contactId ? { smsContactId: to.query.contactId } : {})
      }
    }),
    meta: {
      requiresAuth: true,
      requiresRole: ['admin', 'support', 'super_admin', 'clinical_practice_assistant', 'schedule_manager', 'provider', 'staff'],
      organizationSlug: true
    }
  },
  {
    path: '/:organizationSlug/tools-aids',
    name: 'OrganizationToolsAids',
    component: () => import('../views/admin/ToolsAidsView.vue'),
    meta: { requiresAuth: true, requiresRole: NOTE_AID_EMPLOYEE_ROLES, organizationSlug: true }
  },
  {
    path: '/:organizationSlug/admin/tools-aids',
    redirect: (to) => ({
      path: `/${to.params.organizationSlug}/tools-aids`,
      query: to.query,
      hash: to.hash
    }),
    meta: { requiresAuth: true, requiresRole: NOTE_AID_EMPLOYEE_ROLES, organizationSlug: true }
  },
  {
    path: '/:organizationSlug/admin/communications/messages',
    name: 'OrganizationAdminMessages',
    redirect: (to) => ({
      path: `/${to.params.organizationSlug}/messages`,
      query: { ...to.query }
    })
  },
  {
    path: '/:organizationSlug/admin/communications/chats',
    redirect: (to) => ({
      path: `/${to.params.organizationSlug}/messages`,
      query: { ...to.query }
    })
  },
  {
    path: '/:organizationSlug/admin/communications/campaigns',
    name: 'OrganizationAgencyCampaigns',
    component: () => import('../views/admin/AgencyCampaignsView.vue'),
    meta: { requiresAuth: true, requiresRole: ['admin', 'support', 'staff', 'super_admin', 'school_staff', 'provider', 'clinical_practice_assistant', 'supervisor', 'schedule_manager'], organizationSlug: true }
  },
  {
    path: '/:organizationSlug/admin/communications/thread/:userId/:clientId',
    redirect: (to) => ({
      path: `/${to.params.organizationSlug}/admin/communications`,
      query: { mode: 'home', channel: 'sms', smsClientId: to.params.clientId }
    })
  },
  {
    path: '/:organizationSlug/admin/contacts',
    name: 'OrganizationContacts',
    component: () => import('../views/admin/ContactsView.vue'),
    meta: {
      requiresAuth: true,
      requiresRole: ['admin', 'support', 'staff', 'super_admin', 'provider', 'provider_plus', 'clinical_practice_assistant', 'schedule_manager'],
      organizationSlug: true
    }
  },
  {
    path: '/:organizationSlug/admin/schedule-approvals',
    name: 'OrganizationOfficeScheduleApprovals',
    redirect: (to) => ({
      path: `/${to.params.organizationSlug}/admin/office-approvals`,
      query: { ...to.query, tab: to.query?.tab || 'booking' }
    })
  },
  {
    path: '/:organizationSlug/admin/external-calendar-audit',
    name: 'OrganizationExternalCalendarAudit',
    component: () => import('../views/admin/ExternalCalendarAuditView.vue'),
    meta: { requiresAuth: true, requiresRole: 'schedule_manager', organizationSlug: true }
  },
  {
    path: '/:organizationSlug/admin/booking-conflict-resolver',
    name: 'OrganizationOfficeBookingConflictResolver',
    component: () => import('../views/admin/OfficeBookingConflictResolverView.vue'),
    meta: { requiresAuth: true, requiresRole: 'schedule_manager', organizationSlug: true }
  },
  {
    path: '/:organizationSlug/admin/schedule-audit',
    name: 'OrganizationOfficeScheduleAudit',
    component: () => import('../views/admin/OfficeScheduleAuditView.vue'),
    meta: { requiresAuth: true, requiresRole: 'schedule_manager', organizationSlug: true }
  },
  {
    path: '/:organizationSlug/admin/office-coverage-flags',
    name: 'OrganizationOfficeCoverageFlags',
    component: () => import('../views/admin/OfficeCoverageFlagsView.vue'),
    meta: { requiresAuth: true, requiresRole: 'schedule_manager', organizationSlug: true }
  },
  {
    path: '/:organizationSlug/admin/provider-availability',
    name: 'OrganizationProviderAvailabilityDashboard',
    component: () => import('../views/admin/ProviderAvailabilityDashboardView.vue'),
    meta: { requiresAuth: true, requiresRole: ['admin', 'support', 'staff', 'super_admin', 'clinical_practice_assistant', 'schedule_manager', 'provider_plus'], organizationSlug: true }
  },
  {
    path: '/:organizationSlug/admin/school-clients',
    name: 'OrganizationSchoolClients',
    component: () => import('../views/admin/SchoolClientsView.vue'),
    meta: { requiresAuth: true, requiresRole: ['admin', 'staff', 'super_admin'], organizationSlug: true }
  },
  {
    path: '/:organizationSlug/admin/client-onboarding',
    name: 'OrganizationClientOnboardingWorkspace',
    component: () => import('../views/admin/ClientOnboardingWorkspaceView.vue'),
    meta: {
      requiresAuth: true,
      requiresRole: ['admin', 'staff', 'support', 'super_admin', 'clinical_practice_assistant', 'provider_plus'],
      organizationSlug: true
    }
  },
  {
    path: '/:organizationSlug/provider/client-onboarding',
    name: 'OrganizationProviderClientOnboarding',
    component: () => import('../views/provider/ProviderClientOnboardingView.vue'),
    meta: {
      requiresAuth: true,
      requiresRole: ['provider', 'provider_plus', 'intern', 'supervisor'],
      organizationSlug: true
    }
  },
  {
    path: '/:organizationSlug/admin/school-digital-intakes',
    name: 'OrganizationSchoolPortalDigitalIntakes',
    component: () => import('../views/admin/SchoolPortalDigitalIntakesView.vue'),
    meta: { requiresAuth: true, requiresRole: ['admin', 'support', 'staff', 'super_admin'], organizationSlug: true }
  },
  {
    path: '/:organizationSlug/admin/school-staff-accounts',
    name: 'OrganizationSchoolStaffAccounts',
    component: () => import('../views/admin/SchoolStaffAccountsView.vue'),
    meta: { requiresAuth: true, requiresRole: SCHEDULE_HUB_ROLES, organizationSlug: true }
  },
  {
    path: '/:organizationSlug/admin/school-referral-hub',
    name: 'OrganizationSchoolReferralHub',
    component: () => import('../views/school/SchoolReferralHubView.vue'),
    meta: { requiresAuth: true, requiresRole: SCHEDULE_HUB_ROLES, organizationSlug: true }
  },
  {
    path: '/:organizationSlug/admin/master-school-form',
    name: 'OrganizationMasterSchoolForm',
    component: () => import('../views/school/MasterSchoolFormView.vue'),
    meta: { requiresAuth: true, requiresRole: SCHEDULE_HUB_ROLES, organizationSlug: true }
  },
  {
    path: '/:organizationSlug/admin/master-office-form',
    name: 'OrganizationMasterOfficeForm',
    component: () => import('../views/admin/MasterOfficeFormView.vue'),
    meta: { requiresAuth: true, requiresRole: SCHEDULE_HUB_ROLES, organizationSlug: true }
  },
  {
    path: '/:organizationSlug/admin/master-office-paper',
    name: 'OrganizationMasterOfficePaper',
    component: () => import('../views/admin/MasterOfficePaperView.vue'),
    meta: { requiresAuth: true, requiresRole: SCHEDULE_HUB_ROLES, organizationSlug: true }
  },
  {
    path: '/:organizationSlug/admin/master-channel-form/:channel',
    name: 'OrganizationMasterChannelForm',
    component: () => import('../views/admin/MasterChannelFormView.vue'),
    meta: { requiresAuth: true, requiresRole: SCHEDULE_HUB_ROLES, organizationSlug: true }
  },
  {
    path: '/:organizationSlug/admin/skill-builders-availability',
    name: 'OrganizationSkillBuildersAvailability',
    component: () => import('../views/admin/SkillBuildersAvailabilityView.vue'),
    meta: { requiresAuth: true, requiresRole: 'schedule_manager', allowSubCoordinator: true, organizationSlug: true }
  },
  {
    path: '/:organizationSlug/admin/skill-builders-program-events',
    redirect: (to) => ({
      path: `/${to.params.organizationSlug}/admin/program-events`,
      query: to.query,
      hash: to.hash
    }),
    meta: {
      requiresAuth: true,
      requiresRole: SKILL_BUILDERS_PROGRAM_EVENTS_ROLES,
      allowSubCoordinator: true,
      organizationSlug: true
    }
  },
  {
    path: '/:organizationSlug/admin/program-events',
    name: 'OrganizationSkillBuildersProgramsEvents',
    component: () => import('../views/admin/SkillBuildersProgramsEventsView.vue'),
    meta: {
      requiresAuth: true,
      requiresRole: SKILL_BUILDERS_PROGRAM_EVENTS_ROLES,
      allowSubCoordinator: true,
      organizationSlug: true
    }
  },
  {
    path: '/:organizationSlug/admin/skill-builders-client-management',
    name: 'OrganizationSkillBuildersClientManagement',
    component: () => import('../views/admin/SkillBuildersClientManagementView.vue'),
    meta: { requiresAuth: true, requiresRole: 'schedule_manager', allowSubCoordinator: true, organizationSlug: true }
  },
  {
    path: '/:organizationSlug/admin/skill-builders-my-availability',
    name: 'OrganizationSkillBuildersMyAvailability',
    component: () => import('../views/admin/SkillBuildersProviderAvailabilityView.vue'),
    meta: {
      requiresAuth: true,
      requiresRole: SKILL_BUILDERS_PROGRAM_EVENTS_ROLES,
      allowSubCoordinator: true,
      organizationSlug: true
    }
  },
  {
    path: '/:organizationSlug/admin/documents',
    name: 'OrganizationDocumentsLibrary',
    component: () => import('../views/admin/DocumentsLibraryView.vue'),
    meta: { requiresAuth: true, requiresRole: ['admin', 'support', 'super_admin'], requiresCapability: 'canSignDocuments', organizationSlug: true }
  },
  {
    path: '/:organizationSlug/admin/library-settings',
    name: 'OrganizationLibrarySettings',
    component: () => import('../views/admin/LibrarySettingsView.vue'),
    meta: { requiresAuth: true, requiresCapability: 'canManageLibrary', organizationSlug: true }
  },
  {
    path: '/admin/library-settings',
    name: 'LibrarySettings',
    component: () => import('../views/admin/LibrarySettingsView.vue'),
    meta: { requiresAuth: true, requiresCapability: 'canManageLibrary' }
  },
  {
    path: '/:organizationSlug/admin/contracts',
    name: 'OrganizationContractGenerator',
    component: () => import('../views/admin/ContractGeneratorView.vue'),
    meta: { requiresAuth: true, requiresRole: ['admin', 'support', 'super_admin'], requiresCapability: 'canManageHiring', organizationSlug: true }
  },
  {
    path: '/:organizationSlug/admin/unassigned-documents',
    name: 'OrganizationUnassignedDocuments',
    component: () => import('../views/admin/UnassignedDocumentsView.vue'),
    meta: { requiresAuth: true, requiresRole: ['admin', 'support', 'super_admin', 'staff'], requiresCapability: 'canSignDocuments', organizationSlug: true }
  },
  {
    path: '/:organizationSlug/admin/documents/new',
    name: 'OrganizationDocumentTemplateCreate',
    component: () => import('../views/admin/DocumentTemplateEditorView.vue'),
    meta: { requiresAuth: true, requiresRole: ['admin', 'support', 'super_admin'], requiresCapability: 'canSignDocuments', organizationSlug: true }
  },
  {
    path: '/:organizationSlug/admin/documents/:templateId/edit',
    name: 'OrganizationDocumentTemplateEdit',
    component: () => import('../views/admin/DocumentTemplateEditorView.vue'),
    meta: { requiresAuth: true, requiresRole: ['admin', 'support', 'super_admin'], requiresCapability: 'canSignDocuments', organizationSlug: true }
  },
  {
    path: '/:organizationSlug/admin/letterheads',
    name: 'OrganizationLetterheadsLibrary',
    component: () => import('../views/admin/LetterheadsLibraryView.vue'),
    meta: { requiresAuth: true, requiresRole: ['admin', 'support', 'super_admin'], requiresCapability: 'canSignDocuments', organizationSlug: true }
  },
  {
    path: '/:organizationSlug/admin/agency-progress',
    name: 'OrganizationAgencyProgress',
    component: () => import('../views/admin/AgencyProgressDashboard.vue'),
    meta: {
      requiresAuth: true,
      requiresRole: ['admin', 'support', 'super_admin', 'clinical_practice_assistant', 'provider_plus'],
      organizationSlug: true
    }
  },
  {
    path: '/:organizationSlug/admin/audit-center',
    name: 'OrganizationAuditCenter',
    component: () => import('../views/admin/AuditCenterView.vue'),
    meta: { requiresAuth: true, requiresRole: ['admin', 'support'], organizationSlug: true }
  },
  {
    path: '/:organizationSlug/admin/agencies/:agencyId/progress',
    name: 'OrganizationAgencyProgressById',
    component: () => import('../views/admin/AgencyProgressDashboard.vue'),
    meta: { requiresAuth: true, requiresRole: ['admin', 'support'], organizationSlug: true }
  },
  {
    path: '/:organizationSlug/admin/agencies',
    name: 'OrganizationAgencies',
    redirect: (to) => `/${to.params.organizationSlug}/admin/settings?tab=agencies`
  },
  {
    path: '/:organizationSlug/admin/notifications',
    name: 'OrganizationNotifications',
    redirect: (to) => ({
      path: `/${to.params.organizationSlug}/notifications`,
      query: { ...to.query, scope: 'managed' }
    }),
    meta: { requiresAuth: true, requiresRole: ['admin', 'support', 'provider', 'staff', 'school_staff', 'club_manager'], organizationSlug: true }
  },
  {
    path: '/:organizationSlug/admin/payroll/reports',
    name: 'OrganizationPayrollReports',
    component: () => import('../views/admin/PayrollReportsView.vue'),
    meta: { requiresAuth: true, requiresCapability: 'canManagePayroll', organizationSlug: true }
  },
  {
    path: '/:organizationSlug/admin/receivables',
    name: 'OrganizationReceivables',
    component: () => import('../views/admin/ReceivablesView.vue'),
    meta: { requiresAuth: true, requiresCapability: 'canManagePayroll', organizationSlug: true }
  },
  {
    path: '/:organizationSlug/admin/billing-reports',
    name: 'OrganizationBillingReports',
    component: () => import('../views/admin/BillingReportsView.vue'),
    meta: { requiresAuth: true, requiresCapability: 'canManagePayroll', organizationSlug: true }
  },
  {
    path: '/:organizationSlug/admin/learning-billing',
    name: 'OrganizationLearningBillingDesk',
    component: () => import('../views/admin/LearningBillingDeskView.vue'),
    meta: { requiresAuth: true, requiresRole: ['admin', 'support', 'staff', 'super_admin', 'clinical_practice_assistant'], organizationSlug: true }
  },
  {
    path: '/:organizationSlug/admin/billing-policy-rules',
    name: 'OrganizationBillingPolicyRulesEngine',
    component: () => import('../views/admin/BillingPolicyRulesEngineView.vue'),
    meta: { requiresAuth: true, requiresRole: ['admin', 'support', 'staff', 'super_admin'], organizationSlug: true }
  },
  {
    path: '/:organizationSlug/admin/psychotherapy-compliance',
    name: 'OrganizationPsychotherapyCompliance',
    component: () => import('../views/admin/PsychotherapyComplianceView.vue'),
    meta: { requiresAuth: true, requiresCapability: 'canManagePayroll', organizationSlug: true }
  },
  {
    path: '/:organizationSlug/admin/narriva-compliance',
    name: 'OrganizationNarrivaComplianceReports',
    component: () => import('../views/admin/NarrivaComplianceReportsView.vue'),
    meta: { requiresAuth: true, requiresRole: ['admin', 'agency_admin', 'super_admin'], organizationSlug: true }
  },
  {
    path: '/admin/narriva-compliance',
    name: 'NarrivaComplianceReports',
    component: () => import('../views/admin/NarrivaComplianceReportsView.vue'),
    meta: { requiresAuth: true, requiresRole: ['admin', 'agency_admin', 'super_admin'] }
  },
  {
    path: '/:organizationSlug/admin/payroll/wizard/:periodId?',
    name: 'OrganizationPayrollWizard',
    component: () => import('../views/admin/PayrollWizardView.vue'),
    meta: { requiresAuth: true, requiresCapability: 'canManagePayroll', organizationSlug: true }
  },
  {
    path: '/:organizationSlug/admin/payroll/pending',
    name: 'OrganizationPayrollPendingSubmissions',
    component: () => import('../views/admin/PayrollPendingSubmissionsView.vue'),
    meta: { requiresAuth: true, requiresCapability: 'canManagePayroll', organizationSlug: true }
  },
  {
    path: '/:organizationSlug/admin/payroll',
    name: 'OrganizationPayroll',
    component: () => import('../views/admin/PayrollView.vue'),
    meta: { requiresAuth: true, requiresCapability: 'canManagePayroll', organizationSlug: true }
  },
  {
    path: '/:organizationSlug/admin/expenses',
    name: 'OrganizationExpenses',
    component: () => import('../views/admin/ExpensesView.vue'),
    meta: { requiresAuth: true, requiresCapability: 'canManagePayroll', organizationSlug: true }
  },
  {
    path: '/:organizationSlug/admin/budget-management',
    name: 'OrganizationBudgetManagement',
    component: () => import('../views/admin/BudgetManagementView.vue'),
    meta: { requiresAuth: true, requiresCapability: 'canAccessBudgetManagement', organizationSlug: true }
  },
  {
    path: '/:organizationSlug/admin/gear-inventory',
    name: 'OrganizationGearInventory',
    component: () => import('../views/admin/GearInventoryView.vue'),
    meta: {
      requiresAuth: true,
      requiresRole: ['admin', 'super_admin', 'support', 'staff', 'clinical_practice_assistant', 'provider_plus'],
      organizationSlug: true
    }
  },
  {
    path: '/:organizationSlug/event/:eventSlug',
    name: 'BudgetEventPortal',
    component: () => import('../views/budget/BudgetEventPortalView.vue'),
    meta: { requiresAuth: true, requiresCapability: 'canAccessBudgetManagement', organizationSlug: true }
  },
  {
    path: '/:organizationSlug/skill-builders/event/:eventId',
    alias: '/:organizationSlug/program/event/:eventId',
    name: 'SkillBuildersEventPortal',
    component: () => import('../views/skillBuilders/SkillBuildersEventPortalView.vue'),
    meta: {
      requiresAuth: true,
      requiresRole: SKILL_BUILDERS_PROGRAM_EVENTS_ROLES,
      allowSubCoordinator: true,
      organizationSlug: true
    }
  },
  {
    path: '/:organizationSlug/admin/providers',
    name: 'OrganizationProviderDirectory',
    component: () => import('../views/admin/ProviderDirectoryView.vue'),
    meta: { requiresAuth: true, requiresRole: ['admin', 'support'], organizationSlug: true }
  },
  {
    path: '/:organizationSlug/admin/credentialing',
    name: 'OrganizationAgencyCredentialing',
    component: () => import('../views/admin/AgencyCredentialingView.vue'),
    meta: { requiresAuth: true, requiresCapability: 'canManageCredentialing', organizationSlug: true }
  },
  {
    path: '/:organizationSlug/admin/hiring/rehearsal',
    name: 'OrganizationItscoRehearsal',
    component: () => import('../views/admin/ItscoRehearsalView.vue'),
    meta: { requiresAuth: true, requiresRole: ['admin','super_admin'], requiresCapability: 'canManageHiring', organizationSlug: true }
  },
  {
    path: '/:organizationSlug/admin/hiring/preview',
    name: 'OrganizationHirePacketPreview',
    component: () => import('../views/admin/HirePacketPreviewView.vue'),
    meta: { requiresAuth: true, requiresCapability: 'canManageHiring', organizationSlug: true }
  },
  {
    path: '/:organizationSlug/admin/hiring',
    name: 'OrganizationHiringDashboard',
    component: () => import('../views/admin/HiringWorkspaceView.vue'),
    meta: { requiresAuth: true, requiresCapability: 'canManageHiring', organizationSlug: true }
  },
  {
    path: '/:organizationSlug/admin/hiring/applicants',
    name: 'OrganizationHiringCandidates',
    component: () => import('../views/admin/HiringWorkspaceView.vue'),
    meta: { requiresAuth: true, requiresCapability: 'canManageHiring', organizationSlug: true }
  },
  {
    path: '/:organizationSlug/admin/hiring/people/:userId/packages',
    name: 'OrganizationHirePackages',
    component: () => import('../views/admin/HirePackagesView.vue'),
    meta: { requiresAuth: true, requiresCapability: 'canManageHiring', organizationSlug: true }
  },
  {path:'/:organizationSlug/admin/hiring/onboarding-library',name:'OrganizationOnboardingWorkbench',component:()=>import('../views/admin/OnboardingWorkbenchView.vue'),meta:{requiresAuth:true,requiresCapability:'canManageHiring',organizationSlug:true}},
  {
    path: '/:organizationSlug/admin/hiring/start-pre-hire/:userId',
    name: 'OrganizationStartPreHire',
    component: () => import('../views/admin/StartPreHireView.vue'),
    meta: { requiresAuth: true, requiresCapability: 'canManageHiring', organizationSlug: true }
  },
  {
    path: '/:organizationSlug/admin/pre-hire',
    name: 'OrganizationPreHire',
    component: () => import('../views/admin/PreHireView.vue'),
    meta: { requiresAuth: true, requiresCapability: 'canManageHiring', organizationSlug: true }
  },
  {
    path: '/:organizationSlug/admin/onboarding',
    name: 'OrganizationOnboardingAdmin',
    component: () => import('../views/admin/OnboardingAdminView.vue'),
    meta: { requiresAuth: true, requiresCapability: 'canManageHiring', organizationSlug: true }
  },
  {
    path: '/:organizationSlug/admin/careers',
    name: 'OrganizationCareers',
    redirect: (to) => `/${to.params.organizationSlug}/admin/careers/jobs`,
    meta: { requiresAuth: true, requiresCapability: 'canManageHiring', organizationSlug: true }
  },
  {
    path: '/:organizationSlug/admin/careers/page',
    name: 'OrganizationCareersPageSettings',
    component: () => import('../views/admin/CareersPageSettingsView.vue'),
    meta: { requiresAuth: true, requiresCapability: 'canManageHiring', organizationSlug: true }
  },
  {
    path: '/:organizationSlug/admin/careers/jobs',
    name: 'OrganizationJobPostings',
    component: () => import('../views/admin/JobPostingsView.vue'),
    meta: { requiresAuth: true, requiresCapability: 'canManageHiring', organizationSlug: true }
  },
  {
    path: '/:organizationSlug/admin/employee-relations',
    name: 'OrganizationEmployeeRelations',
    component: () => import('../views/admin/EmployeeRelationsView.vue'),
    meta: { requiresAuth: true, requiresCapability: 'canManageHiring', organizationSlug: true }
  },
  {
    path: '/:organizationSlug/admin/employee-evaluations',
    name: 'OrganizationEmployeeEvaluations',
    component: () => import('../views/admin/EmployeeEvaluationsView.vue'),
    meta: { requiresAuth: true, requiresCapability: 'canManageHiring', organizationSlug: true }
  },
  {
    path: '/:organizationSlug/admin/interview-hub',
    name: 'OrganizationInterviewHub',
    component: () => import('../views/admin/InterviewHubView.vue'),
    meta: { requiresAuth: true, requiresCapability: 'canManageHiring', organizationSlug: true }
  },
  {
    path: '/:organizationSlug/admin/availability-intake',
    name: 'OrganizationAvailabilityIntake',
    component: () => import('../views/admin/AvailabilityIntakeView.vue'),
    meta: { requiresAuth: true, requiresRole: ['admin', 'support', 'super_admin', 'clinical_practice_assistant', 'provider_plus', 'staff'], organizationSlug: true }
  },
  {
    path: '/:organizationSlug/admin/office-approvals',
    name: 'OrganizationOfficeApprovals',
    component: () => import('../views/admin/OfficeApprovalsView.vue'),
    meta: {
      requiresAuth: true,
      requiresRole: ['admin', 'support', 'super_admin', 'clinical_practice_assistant', 'provider_plus', 'staff', 'schedule_manager'],
      organizationSlug: true
    }
  },
  {
    path: '/:organizationSlug/admin/school-approvals',
    name: 'OrganizationSchoolApprovals',
    component: () => import('../views/admin/SchoolApprovalsView.vue'),
    meta: {
      requiresAuth: true,
      requiresRole: ['admin', 'support', 'super_admin', 'clinical_practice_assistant', 'provider_plus', 'staff', 'schedule_manager'],
      organizationSlug: true
    }
  },
  {
    path: '/:organizationSlug/notifications',
    name: 'OrganizationSupervisorNotifications',
    component: () => import('../views/NotificationsHubView.vue'),
    meta: { requiresAuth: true, organizationSlug: true }
  },
  {
    path: '/:organizationSlug/notifications/team',
    name: 'OrganizationTeamNotifications',
    redirect: (to) => ({
      path: `/${to.params.organizationSlug}/notifications`,
      query: { ...to.query, scope: 'team' }
    }),
    meta: { requiresAuth: true, requiresRole: 'supervisor_or_cpa', organizationSlug: true }
  },
  {
    path: '/:organizationSlug/admin/find-providers',
    name: 'OrganizationAdminFindProviders',
    component: () => import('../views/FindProviderWorkspaceView.vue'),
    meta: { requiresAuth: true, requiresRole: ['admin', 'support', 'super_admin', 'clinical_practice_assistant', 'provider_plus', 'supervisor'], organizationSlug: true }
  },
  {
    path: '/:organizationSlug/supervisor/availability-lab',
    name: 'OrganizationSupervisorAvailabilityLab',
    component: () => import('../views/FindProviderWorkspaceView.vue'),
    meta: { requiresAuth: true, requiresRole: ['supervisor'], organizationSlug: true }
  },
  // Legacy agency slug route (backward compatibility)
  {
    path: '/:agencySlug/login',
    name: 'AgencyLogin',
    component: () => import('../views/LoginView.vue'),
    meta: { requiresGuest: true, agencySlug: true }
  },
  // Platform default routes
  {
    path: '/login',
    name: 'Login',
    component: () => import('../views/LoginView.vue'),
    meta: { requiresGuest: true }
  },
  {
    path: '/session-ended',
    name: 'SessionEnded',
    component: () => import('../views/SessionEndedView.vue'),
    meta: { requiresGuest: true }
  },
  {
    path: '/:organizationSlug/session-ended',
    name: 'OrganizationSessionEnded',
    component: () => import('../views/SessionEndedView.vue'),
    meta: { requiresGuest: true, agencySlug: true }
  },
  {
    path: '/signup/club-manager',
    name: 'ClubManagerSignup',
    component: () => import('../views/ClubManagerSignupView.vue'),
    meta: { requiresGuest: true }
  },
  {
    path: '/verify-club-manager-email',
    name: 'VerifyClubManagerEmail',
    component: () => import('../views/VerifyClubManagerEmailView.vue'),
    meta: { requiresGuest: true }
  },
  {
    path: '/initial-setup/:token',
    alias: '/new_account/:token',
    name: 'InitialSetup',
    component: () => import('../views/InitialSetupView.vue'),
    meta: { requiresGuest: true }
  },
  {
    path: '/change-password',
    name: 'ChangePassword',
    component: () => import('../views/ChangePasswordView.vue'),
    meta: { requiresAuth: true, accountSecurity: true }
  },
  {
    path: '/messages',
    name: 'Messages',
    component: () => import('../views/admin/PlatformChatsView.vue'),
    meta: {
      requiresAuth: true,
      requiresRole: ['admin', 'support', 'super_admin', 'clinical_practice_assistant', 'schedule_manager', 'provider', 'provider_plus', 'staff', 'school_staff', 'intern', 'intern_plus', 'supervisor']
    }
  },
  {
    path: '/office-checkin-responses/:submissionId',
    name: 'OfficeCheckinResponses',
    component: () => import('../views/provider/OfficeCheckinResponsesView.vue'),
    meta: { requiresAuth: true }
  },
  {
    path: '/:organizationSlug/office-checkin-responses/:submissionId',
    name: 'OrganizationOfficeCheckinResponses',
    component: () => import('../views/provider/OfficeCheckinResponsesView.vue'),
    meta: { requiresAuth: true }
  },
  {
    path: '/dashboard',
    name: 'Dashboard',
    component: () => import('../views/DashboardView.vue'),
    meta: { requiresAuth: true, blockApprovedEmployees: true }
  },
  {
    path: '/provider/year-update',
    name: 'ProviderYearUpdateHub',
    redirect: (to) => ({
      path: '/provider/year-update/flow',
      query: to.query,
      hash: to.hash,
    }),
  },
  {
    path: '/provider/year-update/flow',
    name: 'ProviderYearUpdateFlow',
    component: () => import('../views/provider/ProviderYearUpdateFlowView.vue'),
    meta: {
      requiresAuth: true,
      requiresRole: [
        'provider',
        'provider_plus',
        'intern',
        'intern_plus',
        'admin',
        'super_admin',
        'support',
        'clinical_practice_assistant',
        'supervisor'
      ]
    }
  },
  {
    path: '/:organizationSlug/provider/year-update',
    name: 'OrganizationProviderYearUpdateHub',
    redirect: (to) => ({
      path: `/${to.params.organizationSlug}/provider/year-update/flow`,
      query: to.query,
      hash: to.hash,
    }),
  },
  {
    path: '/:organizationSlug/provider/year-update/flow',
    name: 'OrganizationProviderYearUpdateFlow',
    component: () => import('../views/provider/ProviderYearUpdateFlowView.vue'),
    meta: {
      requiresAuth: true,
      organizationSlug: true,
      requiresRole: [
        'provider',
        'provider_plus',
        'intern',
        'intern_plus',
        'admin',
        'super_admin',
        'support',
        'clinical_practice_assistant',
        'supervisor'
      ]
    }
  },

  {
    path: '/provider/update',
    name: 'ProviderUpdateFlow',
    component: () => import('../views/provider/ProviderUpdateFlowView.vue'),
    meta: {
      requiresAuth: true,
      requiresRole: [
        'provider',
        'provider_plus',
        'intern',
        'intern_plus',
        'admin',
        'super_admin',
        'support',
        'staff',
        'clinical_practice_assistant',
        'supervisor'
      ]
    }
  },
  {
    path: '/:organizationSlug/provider/update',
    name: 'OrganizationProviderUpdateFlow',
    component: () => import('../views/provider/ProviderUpdateFlowView.vue'),
    meta: {
      requiresAuth: true,
      organizationSlug: true,
      requiresRole: [
        'provider',
        'provider_plus',
        'intern',
        'intern_plus',
        'admin',
        'super_admin',
        'support',
        'staff',
        'clinical_practice_assistant',
        'supervisor'
      ]
    }
  },
  {
    path: '/operations-dashboard',
    name: 'OperationsDashboard',
    component: () => import('../views/ProviderPlusDashboardView.vue'),
    meta: { requiresAuth: true, requiresRole: [...PROVIDER_PLUS_EXPERIENCE_ROLES, 'admin', 'super_admin'] }
  },
  {
    path: '/provider-plus-dashboard',
    name: 'ProviderPlusDashboardLegacy',
    redirect: '/operations-dashboard',
    meta: { requiresAuth: true, requiresRole: [...PROVIDER_PLUS_EXPERIENCE_ROLES, 'admin', 'super_admin'] }
  },
  {
    path: '/mydashboard',
    name: 'MyDashboardLegacy',
    redirect: '/dashboard',
    meta: { requiresAuth: true }
  },
  {
    path: '/challenges',
    redirect: () => `/${NATIVE_APP_ORG_SLUG}/my_club_dashboard`
  },
  {
    path: '/challenges/:id',
    redirect: (to) => `/${NATIVE_APP_ORG_SLUG}/season/${to.params.id}`
  },
  {
    path: '/learning/classes/:classId',
    name: 'LearningClassWorkspace',
    component: () => import('../views/learning/LearningClassWorkspaceView.vue'),
    meta: { requiresAuth: true }
  },
  {
    path: '/class-presentation-builder',
    name: 'ClassPresentationTemplateStudio',
    component: () => import('../views/classroom/ClassPresentationBuilderView.vue'),
    meta: { requiresAuth: true }
  },
  {
    path: '/class-presentation-builder/:eventId',
    name: 'ClassPresentationBuilder',
    component: () => import('../views/classroom/ClassPresentationBuilderView.vue'),
    meta: { requiresAuth: true }
  },
  {
    path: '/class-presentation-dashboard/:eventId',
    name: 'ClassPresentationDashboard',
    component: () => import('../views/classroom/ClassPresentationDashboardView.vue'),
    meta: { requiresAuth: true }
  },
  {
    path: '/in-person-tutoring-builder/:sessionId?',
    name: 'InPersonTutoringBuilder',
    component: () => import('../views/tutoring/InPersonTutoringBuilderView.vue'),
    meta: { requiresAuth: true }
  },
  {
    path: '/in-person-tutoring-session/:sessionId',
    name: 'InPersonTutoringSession',
    component: () => import('../views/tutoring/InPersonTutoringSessionView.vue'),
    meta: { requiresAuth: true }
  },
  ...['/:organizationSlug/tutoring-library','/tutoring-library'].map((path,i)=>({path,name:'TutoringResourceLibrary'+i,component:()=>import('../views/tutoring/TutoringLibraryView.vue'),meta:{requiresAuth:true,organizationSlug:i===0}})),
  ...['/:organizationSlug/tutoring/student-board','/tutoring/student-board'].map((path,i)=>({path,name:'TutoringStudentBoard'+i,component:()=>import('../views/tutoring/StudentBoardDeviceView.vue'),meta:{requiresAuth:false,tutoringGuest:true,sessionHub:true}})),
  ...['/:organizationSlug/tutoring/invite','/tutoring/invite','/:organizationSlug/tutoring/invite/:token','/tutoring/invite/:token','/:organizationSlug/tutoring/guest/:guestSessionId','/tutoring/guest/:guestSessionId'].map((path,i)=>({path,name:'TutoringGuest'+i,component:()=>import('../views/tutoring/TutoringGuestView.vue'),meta:{requiresAuth:false,tutoringGuest:true,sessionHub:true}})),
  ...['/tutoring-session/room/:roomRef','/:organizationSlug/tutoring-session/room/:roomRef'].map((path,i)=>({path,name:i?'OrganizationBookedSessionHub':'BookedSessionHub',component:()=>import('../views/tutoring/BookedSessionEntry.vue'),meta:{sessionHub:true,requiresAuth:true,organizationSlug:!!i}})),
  {
    path: '/tutoring-session/appointment/:appointmentId',
    alias: '/tutoring/appointment/:appointmentId',
    name: 'VirtualTutoringAppointment',
    component: () => import('../views/tutoring/BookedSessionEntry.vue'),
    meta: { sessionHub:true, requiresAuth: true }
  },
  {
    path: '/:organizationSlug/tutoring-session/appointment/:appointmentId',
    alias: '/:organizationSlug/tutoring/appointment/:appointmentId',
    name: 'OrganizationVirtualTutoringAppointment',
    component: () => import('../views/tutoring/BookedSessionEntry.vue'),
    meta: { sessionHub:true, requiresAuth: true, organizationSlug: true }
  },
  {
    path: '/tutoring-session/:sessionId',
    name: 'VirtualTutoringSession',
    component: () => import('../views/tutoring/VirtualTutoringSessionView.vue'),
    meta: { sessionHub:true, requiresAuth: true }
  },
  {
    path: '/counseling',
    name: 'CounselingLobby',
    component: () => import('../views/counseling/CounselingLobbyView.vue'),
    meta: { requiresAuth: true }
  },
  {
    path: '/counseling/practice/:activityId',
    name: 'ActivityPractice',
    component: () => import('../views/counseling/ActivityPracticeView.vue'),
    meta: { requiresAuth: true }
  },
  {
    path: '/counseling/session/:sessionId',
    name: 'CounselingSession',
    component: () => import('../views/counseling/CounselingSessionView.vue'),
    meta: { requiresAuth: false }
  },
  {
    path: '/counseling/join/:sessionId',
    name: 'CounselingJoin',
    component: () => import('../views/counseling/CounselingSessionView.vue'),
    meta: { requiresAuth: false }
  },
  {
    path: '/counseling/invite/:token',
    name: 'CounselingInvite',
    component: () => import('../views/counseling/CounselingInviteView.vue'),
    meta: { requiresAuth: false }
  },
  {
    path: '/club-store/:orgId',
    name: 'ClubStore',
    component: () => import('../views/ClubStoreView.vue'),
    meta: { requiresAuth: true }
  },
  {
    path: '/guardian',
    name: 'GuardianPortal',
    component: () => import('../views/guardian/GuardianPortalView.vue'),
    meta: { requiresAuth: true, requiresRole: ['client_guardian', 'client'] }
  },
  {
    path: '/guardian/skill-builders/event/:eventId',
    name: 'GuardianSkillBuilderEvent',
    component: () => import('../views/guardian/GuardianSkillBuildersEventView.vue'),
    meta: { requiresAuth: true, requiresRole: 'client_guardian' }
  },
  {
    path: '/guardian/program-event/:eventId',
    name: 'GuardianProgramEvent',
    component: () => import('../views/guardian/GuardianSkillBuildersEventView.vue'),
    meta: { requiresAuth: true, requiresRole: 'client_guardian' }
  },
  {
    path: '/guardian/waivers',
    name: 'GuardianWaivers',
    component: () => import('../views/guardian/GuardianWaiversView.vue'),
    meta: { requiresAuth: true, requiresRole: 'client_guardian' }
  },
  {
    path: '/preferences',
    name: 'Preferences',
    redirect: '/dashboard?tab=my&my=preferences',
    meta: { requiresAuth: true }
  },
  {
    path: '/settings',
    name: 'MySettings',
    redirect: '/dashboard?tab=my&my=preferences',
    meta: { requiresAuth: true }
  },
  {
    path: '/:organizationSlug/settings',
    name: 'OrganizationMySettings',
    redirect: (to) => `/${to.params.organizationSlug}/dashboard?tab=my&my=preferences`,
    meta: { requiresAuth: true, organizationSlug: true }
  },
  {
    path: '/credentials',
    name: 'Credentials',
    redirect: '/dashboard?tab=my&my=credentials',
    meta: { requiresAuth: true }
  },
  {
    path: '/buildings',
    component: () => import('../views/OfficeShellView.vue'),
    meta: { requiresAuth: true, requiresRole: SCHEDULE_HUB_ROLES },
    children: [
      { path: '', name: 'Buildings', redirect: '/buildings/schedule' },
      {
        path: 'schedule',
        name: 'BuildingsSchedule',
        component: () => import('../views/OfficeScheduleView.vue'),
        meta: { requiresAuth: true }
      },
      {
        path: 'review',
        name: 'BuildingsReview',
        component: () => import('../views/OfficeReviewView.vue'),
        meta: { requiresAuth: true }
      },
      {
        path: 'settings',
        name: 'BuildingsSettings',
        component: () => import('../views/OfficeSettingsView.vue'),
        meta: { requiresAuth: true }
      }
    ]
  },
  // Redirect old office URLs (backward-compatible)
  {
    path: '/office',
    name: 'OfficeLegacy',
    redirect: '/buildings',
    meta: { requiresAuth: true }
  },
  {
    path: '/office/schedule',
    name: 'OfficeScheduleLegacy2',
    redirect: '/buildings/schedule',
    meta: { requiresAuth: true }
  },
  {
    path: '/office/settings',
    name: 'OfficeSettingsLegacy2',
    redirect: '/buildings/settings',
    meta: { requiresAuth: true }
  },
  {
    path: '/office/review',
    name: 'OfficeReviewLegacy2',
    redirect: '/buildings/review',
    meta: { requiresAuth: true }
  },
  {
    path: '/hire-orientation',
    name: 'HireOrientation',
    component: () => import('../views/HireOrientationView.vue'),
    meta: { requiresAuth: true }
  },
  {
    path: '/my-meetings',
    name: 'MyMeetings',
    component: () => import('../views/MyMeetingsView.vue'),
    meta: { requiresAuth: true }
  },
  {
    path: '/my-schedule',
    name: 'MySchedule',
    redirect: myScheduleDestination,
    meta: { requiresAuth: true }
  },
  {
    path: '/workforce-operations',
    name: 'WorkforceOperations',
    component: () => import('../views/ScheduleHubView.vue'),
    meta: { requiresAuth: true, requiresRole: SCHEDULE_HUB_VIEW_ROLES }
  },
  {
    path: '/school-operations',
    name: 'SchoolOperations',
    component: () => import('../views/SchoolOperationsHubView.vue'),
    meta: { requiresAuth: true, requiresRole: SCHEDULE_HUB_ROLES }
  },
  { path: '/practice-transition', name: 'PracticeTransition', component: () => import('../views/PracticeTransitionView.vue'), meta: { hideNav: true, practiceTransitionWorkspace: true, requiresAuth: true } },
  {
    path: '/auricwell-operations',
    name: 'AuricWellOperations',
    component: () => import('../views/AuricWellOperationsHubView.vue'),
    meta: { requiresAuth: true, requiresRole: ['admin', 'super_admin'] }
  },
  {
    path: '/people-operations',
    name: 'PeopleOperations',
    component: () => import('../views/PeopleOperationsHubView.vue'),
    meta: { requiresAuth: true }
  },
  // Legacy redirect: /schedule → /workforce-operations
  {
    path: '/schedule',
    name: 'OfficeScheduleLegacy',
    redirect: '/workforce-operations'
  },
  // Legacy redirect: /admin/caseload-hub → /school-operations
  {
    path: '/admin/caseload-hub',
    name: 'CaseloadHubIndex',
    redirect: '/school-operations'
  },
  {
    path: '/schedule/event-staffing',
    name: 'EventStaffingRequests',
    component: () => import('../views/EventStaffingRequestsView.vue'),
    meta: { requiresAuth: true, requiresRole: SCHEDULE_HUB_ROLES }
  },
  {
    path: '/schedule/staff',
    name: 'StaffScheduleCompare',
    component: () => import('../views/StaffScheduleCompareView.vue'),
    meta: { requiresAuth: true, requiresRole: STAFF_SCHEDULE_COMPARE_ROLES }
  },
  {
    path: '/schedule/board/:locationId',
    name: 'OfficeScheduleBoard',
    component: () => import('../views/OfficeScheduleBoardView.vue'),
    meta: { requiresGuest: false }
  },
  {
    path: '/module/:id',
    name: 'Module',
    component: () => import('../views/ModuleView.vue'),
    meta: { requiresAuth: true, blockPendingUsers: true }
  },
  {
    path: '/admin',
    name: 'AdminDashboard',
    component: () => import('../views/admin/AdminDashboard.vue'),
    meta: { requiresAuth: true, requiresRole: ['admin', 'support'], platformCommandCenter: true }
  },
  {
    path: '/platform-dashboard',
    name: 'PlatformSuperadminDashboard',
    component: () => import('../views/admin/AdminDashboard.vue'),
    meta: { requiresAuth: true, requiresRole: 'super_admin', platformCommandCenter: true }
  },
  {
    path: '/learning-admin',
    name: 'TrainingImportWorkspace',
    component: () => import('../views/admin/TrainingImportWorkspace.vue'),
    meta: { requiresAuth: true, requiresRole: ['admin', 'support', 'super_admin'], requiresCapability: 'canViewTraining' }
  },
  {
    path: '/admin/modules',
    name: 'ModuleManager',
    component: () => import('../views/admin/ModuleManager.vue'),
    meta: { requiresAuth: true, requiresRole: ['admin', 'support'], requiresCapability: 'canViewTraining' }
  },
  {
    path: '/admin/checklist-items',
    name: 'ChecklistItems',
    component: () => import('../views/admin/ChecklistItemsView.vue'),
    meta: { requiresAuth: true, requiresRole: ['admin', 'support'] }
  },
  {
    path: '/admin/modules/:id/builder',
    name: 'CourseBuilder',
    component: () => import('../views/admin/CourseBuilderView.vue'),
    meta: { requiresAuth: true, requiresRole: ['admin', 'support'], requiresCapability: 'canViewTraining' }
  },
  {
    path: '/admin/modules/:id/content-editor',
    name: 'ModuleContentEditor',
    redirect: (to) => ({ name: 'CourseBuilder', params: { id: to.params.id } })
  },
  {
    path: '/admin/digital-forms',
    name: 'DigitalForms',
    component: () => import('../views/admin/IntakeLinksView.vue'),
    meta: { requiresAuth: true, requiresRole: ['admin', 'support', 'staff', 'super_admin'] }
  },
  {
    path: '/admin/surveys',
    name: 'SurveyBuilder',
    component: () => import('../views/admin/SurveyBuilderView.vue'),
    meta: { requiresAuth: true, requiresRole: ['admin', 'support', 'staff', 'super_admin', 'provider_plus'] }
  },
  {
    path: '/admin/company-events',
    name: 'CompanyEvents',
    component: () => import('../views/admin/CompanyEventsView.vue'),
    meta: { requiresAuth: true, requiresRole: ['admin', 'support', 'staff', 'super_admin', 'provider_plus', 'club_manager', 'provider', 'intern', 'intern_plus', 'clinical_practice_assistant', 'supervisor', 'schedule_manager'] }
  },
  {
    path: '/admin/surveys/:id/results',
    name: 'SurveyResults',
    component: () => import('../views/admin/SurveyResultsView.vue'),
    meta: { requiresAuth: true, requiresRole: ['admin', 'support', 'staff', 'super_admin', 'provider_plus'] }
  },
  {
    path: '/admin/facilitator-availability',
    name: 'FacilitatorAvailability',
    component: () => import('../views/admin/FacilitatorAvailabilityView.vue'),
    meta: { requiresAuth: true, requiresRole: ['admin', 'support', 'staff', 'super_admin'] }
  },
  {
    path: '/facilitator-availability/:requestId',
    name: 'FacilitatorAvailabilityForm',
    component: () => import('../views/FacilitatorAvailabilityFormView.vue'),
    meta: { requiresAuth: true }
  },
  {
    path: '/admin/intake-links',
    redirect: '/admin/digital-forms'
  },
  {
    path: '/admin/users/:userId',
    name: 'UserProfile',
    component: () => import('../views/admin/UserProfileView.vue'),
    meta: {
      requiresAuth: true,
      requiresRole: ['admin', 'super_admin', 'support', 'clinical_practice_assistant']
    }
  },
  {
    path: '/admin/users',
    name: 'UserManager',
    component: () => import('../views/admin/UserManager.vue'),
    meta: {
      requiresAuth: true,
      requiresRole: ['admin', 'super_admin', 'clinical_practice_assistant']
    }
  },
  {
    path: '/admin/mailbox-import',
    name: 'MboxMailboxImport',
    component: () => import('../views/admin/MboxMailboxImportView.vue'),
    meta: {
      requiresAuth: true,
      requiresRole: ['super_admin']
    }
  },
  {
    path: '/admin/announcements',
    name: 'AnnouncementsHub',
    component: () => import('../views/admin/AnnouncementsHubView.vue'),
    meta: {
      requiresAuth: true,
      requiresRole: ['admin', 'support', 'super_admin', 'staff', 'clinical_practice_assistant']
    }
  },
  {
    path: '/admin/guardians',
    name: 'GuardiansManagement',
    component: () => import('../views/admin/GuardiansView.vue'),
    meta: { requiresAuth: true, requiresRole: ['admin', 'support'] }
  },
  {
    path: '/admin/clients/:clientId(\\d+)',
    name: 'ClientProfile',
    component: () => import('../views/admin/ClientProfileView.vue'),
    meta: { requiresAuth: true, requiresRole: CLIENT_RECORD_ROLES }
  },
  {
    path: '/admin/clients',
    name: 'ClientManagement',
    component: () => import('../views/admin/ClientManagementView.vue'),
    meta: { requiresAuth: true, requiresRole: CLIENT_RECORD_ROLES }
  },
  {
    path: '/admin/office-hub',
    name: 'OfficeHub',
    component: () => import('../views/admin/OfficeHubView.vue'),
    meta: {
      requiresAuth: true,
      requiresRole: ['admin', 'support', 'staff', 'super_admin', 'provider_plus', 'clinical_practice_assistant'],
      allowSubCoordinator: true
    }
  },
  {
    path: '/admin/office-clients',
    name: 'OfficeClients',
    component: () => import('../views/admin/OfficeClientsView.vue'),
    meta: {
      requiresAuth: true,
      requiresRole: ['admin', 'support', 'staff', 'super_admin', 'provider_plus', 'clinical_practice_assistant'],
      allowSubCoordinator: true
    }
  },
  {
    path: '/admin/referral-directory',
    name: 'ReferralDirectory',
    component: () => import('../views/admin/ReferralDirectoryView.vue'),
    meta: { requiresAuth: true, requiresRole: ['admin', 'support', 'staff', 'provider', 'provider_plus', 'super_admin'] }
  },
  {
    path: '/notes-to-sign',
    redirect: to => ({ name: 'NoteAid', query: { ...to.query, launchIntent: 'cosign' }, hash: to.hash })
  },
  {
    path: '/note-aid',
    name: 'NoteAid',
    // Note Workspace now runs the Clinical Director Agent note generator.
    component: () => import('../views/admin/ClinicalNoteGeneratorView.vue'),
    meta: { requiresAuth: true, requiresRole: NOTE_AID_EMPLOYEE_ROLES }
  },
  {
    path: '/therapy-notes-generator',
    name: 'TherapyNotesGenerator',
    component: () => import('../views/TherapyNotesGeneratorView.vue'),
    meta: { requiresAuth: true, requiresRole: NOTE_AID_EMPLOYEE_ROLES }
  },
  {
    path: '/admin/note-aid',
    redirect: (to) => ({ path: '/note-aid', query: to.query, hash: to.hash }),
    meta: { requiresAuth: true, requiresRole: NOTE_AID_EMPLOYEE_ROLES }
  },
  {
    path: '/admin/session-recording',
    name: 'SessionRecording',
    component: () => import('../views/admin/SessionRecordingView.vue'),
    meta: { requiresAuth: true, requiresRole: SESSION_RECORDING_ROUTE_ROLES }
  },
  {
    path: '/admin/compliance-corner',
    redirect: '/workforce-operations',
    meta: { requiresAuth: true }
  },
  {
    path: '/admin/presence',
    name: 'PresenceTeamBoard',
    component: () => import('../views/admin/PresenceTeamBoardView.vue'),
    meta: { requiresAuth: true, requiresRole: ['admin', 'support', 'super_admin'] }
  },
  {
    path: '/admin/beta-feedback',
    name: 'BetaFeedbackAdmin',
    component: () => import('../views/admin/BetaFeedbackAdminView.vue'),
    meta: { requiresAuth: true, requiresRole: ['super_admin'] }
  },
  {
    path: '/admin/ask-assistant-review',
    name: 'AskAssistantReviewAdmin',
    component: () => import('../views/admin/AskAssistantReviewAdminView.vue'),
    meta: { requiresAuth: true, requiresRole: ['super_admin'] }
  },
  {
    path: '/admin/public-marketing-pages',
    name: 'PublicMarketingPagesAdmin',
    component: () => import('../views/admin/PublicMarketingPagesAdminView.vue'),
    meta: { requiresAuth: true, requiresRole: ['super_admin'] }
  },
  {
    path: '/admin/sstc/clubs',
    name: 'SstcClubsAdmin',
    component: () => import('../views/admin/SstcClubsAdmin.vue'),
    meta: { requiresAuth: true, requiresRole: ['super_admin'] }
  },
  {
    path: '/admin/management-team',
    name: 'AgencyManagementTeam',
    component: () => import('../views/admin/AgencyManagementTeamView.vue'),
    meta: { requiresAuth: true, requiresRole: ['admin', 'support', 'staff', 'super_admin'] }
  },
  // Backward compatible: old route now redirects to Note Workspace.
  {
    path: '/admin/clinical-note-generator',
    name: 'ClinicalNoteGenerator',
    redirect: '/note-aid',
    meta: { requiresAuth: true, requiresRole: NOTE_AID_EMPLOYEE_ROLES }
  },
  {
    path: '/admin/schools/import',
    name: 'SchoolContactsImport',
    component: () => import('../views/admin/SchoolContactsImportView.vue'),
    meta: { requiresAuth: true, requiresRole: ['admin', 'support'] }
  },
  {
    path: '/admin/school-contact-plans',
    name: 'SchoolContactPlans',
    component: () => import('../views/admin/SchoolContactPlansView.vue'),
    meta: { requiresAuth: true, requiresRole: ['admin', 'super_admin'] }
  },
  {
    path: '/admin/schools/overview',
    name: 'SchoolOverviewDashboard',
    component: () => import('../views/admin/SchoolOverviewDashboard.vue'),
    meta: {
      requiresAuth: true,
      requiresRole: ['admin', 'support', 'staff', 'super_admin', 'provider_plus', 'clinical_practice_assistant'],
      allowSubCoordinator: true
    }
  },
  {
    path: '/admin/school-reinit/:schoolOrganizationId',
    name: 'SchoolReinitAdmin',
    component: () => import('../views/admin/SchoolReinitAdminView.vue'),
    meta: {
      requiresAuth: true,
      requiresRole: ['admin', 'support', 'staff', 'super_admin', 'provider_plus', 'clinical_practice_assistant'],
      allowSubCoordinator: true
    }
  },
  {
    path: '/admin/school-portals',
    name: 'SchoolPortals',
    component: () => import('../views/admin/SchoolOverviewDashboard.vue'),
    meta: {
      requiresAuth: true,
      requiresRole: ['admin', 'support', 'staff', 'super_admin', 'provider_plus', 'clinical_practice_assistant'],
      allowSubCoordinator: true
    }
  },
  {
    path: '/admin/school-portals-hub',
    name: 'SchoolPortalsHub',
    component: () => import('../views/admin/SchoolPortalsHubView.vue'),
    meta: {
      requiresAuth: true,
      requiresRole: ['admin', 'support', 'staff', 'super_admin', 'provider_plus', 'clinical_practice_assistant'],
      allowSubCoordinator: true
    }
  },
  {
    path: '/admin/provider-year-update',
    name: 'ProviderYearUpdateAdmin',
    component: () => import('../views/admin/ProviderYearUpdateAdminView.vue'),
    meta: {
      requiresAuth: true,
      requiresRole: ['admin', 'support', 'staff', 'super_admin', 'provider_plus', 'clinical_practice_assistant'],
      allowSubCoordinator: true
    }
  },

  {
    path: '/workplace-handbook',
    name: 'WorkplaceHandbook',
    component: () => import('../views/WorkplaceHandbookView.vue'),
    meta: { requiresAuth: true }
  },
  {
    path: '/admin/document-library',
    name: 'WorkplaceDocumentLibrary',
    component: () => import('../views/admin/WorkplaceDocumentLibraryView.vue'),
    meta: { requiresAuth: true, requiresRole: ['admin', 'support', 'super_admin'] }
  },
  {
    path: '/admin/provider-update',
    name: 'ProviderUpdateAdmin',
    component: () => import('../views/admin/ProviderUpdateAdminView.vue'),
    meta: {
      requiresAuth: true,
      requiresRole: ['admin', 'support', 'staff', 'super_admin', 'provider_plus', 'clinical_practice_assistant'],
      allowSubCoordinator: true
    }
  },
  {
    path: '/admin/school-reports',
    name: 'SchoolReports',
    component: () => import('../views/admin/SchoolReportsView.vue'),
    meta: {
      requiresAuth: true,
      requiresRole: ['admin', 'support', 'staff', 'super_admin', 'provider_plus', 'clinical_practice_assistant'],
      allowSubCoordinator: true
    }
  },
  {
    path: '/admin/unfinished-digital-forms',
    name: 'UnfinishedDigitalForms',
    component: () => import('../views/admin/UnfinishedDigitalFormsView.vue'),
    meta: {
      requiresAuth: true,
      requiresRole: ['admin', 'support', 'staff', 'super_admin', 'provider_plus', 'clinical_practice_assistant'],
      allowSubCoordinator: true
    }
  },
  {
    path: '/admin/school-onboarding',
    name: 'SchoolOnboardingAdmin',
    component: () => import('../views/admin/SchoolOnboardingAdminView.vue'),
    meta: {
      requiresAuth: true,
      requiresRole: ['admin', 'support', 'staff', 'super_admin', 'provider_plus', 'clinical_practice_assistant'],
      allowSubCoordinator: true
    }
  },
  {
    path: '/client-exchange',
    name: 'ClientExchange',
    component: () => import('../views/ClientExchangeView.vue'),
    meta: {
      requiresAuth: true,
      requiresRole: CLIENT_EXCHANGE_ROLES,
      allowSubCoordinator: true
    }
  },
  {
    path: '/admin/office-intake-queue',
    name: 'OfficeIntakeQueue',
    component: () => import('../views/admin/OfficeIntakeQueueView.vue'),
    meta: {
      requiresAuth: true,
      requiresRole: ['admin', 'support', 'staff', 'super_admin', 'provider_plus', 'clinical_practice_assistant'],
      allowSubCoordinator: true
    }
  },
  {
    path: '/office-intake/:agencySlug',
    name: 'PublicOfficeIntake',
    component: () => import('../views/public/PublicOfficeIntakeView.vue'),
    meta: { requiresGuest: false }
  },
  {
    path: '/join-design-preview',
    name: 'JoinDesignPreview',
    component: () => import('../views/public/JoinDesignPreviewView.vue'),
    meta: { requiresGuest: false, publicPageDesignPreview: true, hideNav: true }
  },
  {
    path: '/join/:agencySlug',
    name: 'AdaptiveJoinHub',
    component: () => import('../views/public/AdaptiveJoinHubView.vue'),
    meta: { requiresGuest: false, hideNav: true }
  },
  {
    path: '/join/:agencySlug/:serviceType(counseling|tutoring|learning|coaching|consulting|evaluation)/co-guardian/:token',
    name: 'CoGuardianInvite',
    component: () => import('../views/public/CoGuardianInviteView.vue'),
    meta: { requiresGuest: false, hideNav: true }
  },
  {
    path: '/join/:agencySlug/:serviceType(counseling|tutoring|learning|coaching|consulting|evaluation)',
    name: 'AdaptiveJoinService',
    component: () => import('../views/public/AdaptiveJoinView.vue'),
    meta: { requiresGuest: false, hideNav: true }
  },
  {
    path: '/join/:agencySlug/join_counseling',
    redirect: (to) => ({ path: `/join/${to.params.agencySlug}/counseling`, query: to.query, hash: to.hash })
  },
  {
    path: '/join/:agencySlug/join_tutoring',
    redirect: (to) => ({ path: `/join/${to.params.agencySlug}/tutoring`, query: to.query, hash: to.hash })
  },
  {
    path: '/:organizationSlug/join_counseling',
    redirect: (to) => ({
      path: `/${to.params.organizationSlug}/join/counseling`,
      query: to.query,
      hash: to.hash
    })
  },
  {
    path: '/:organizationSlug/join_tutoring',
    redirect: (to) => ({
      path: `/${to.params.organizationSlug}/join/tutoring`,
      query: to.query,
      hash: to.hash
    })
  },
  {
    path: '/:organizationSlug/join/:serviceType(counseling|tutoring|learning|coaching|consulting|evaluation)/co-guardian/:token',
    name: 'OrganizationCoGuardianInvite',
    component: () => import('../views/public/CoGuardianInviteView.vue'),
    meta: { requiresGuest: false, hideNav: true, organizationSlug: true }
  },
  {
    path: '/:organizationSlug/join/:serviceType(counseling|tutoring|learning|coaching|consulting|evaluation)',
    name: 'OrganizationAdaptiveJoinService',
    component: () => import('../views/public/AdaptiveJoinView.vue'),
    meta: { requiresGuest: false, hideNav: true, organizationSlug: true }
  },
  {
    path: '/admin/materials-requests',
    name: 'MaterialsRequests',
    component: () => import('../views/admin/MaterialsRequestsView.vue'),
    meta: { requiresAuth: true, requiresRole: SCHEDULE_HUB_ROLES }
  },
  {
    path: '/admin/caseload-hub/schools-staff',
    name: 'CaseloadHubSchoolsStaff',
    component: () => import('../views/admin/caseload-hub/CaseloadHubSchoolsStaffView.vue'),
    meta: {
      requiresAuth: true,
      requiresRole: [
        'admin',
        'support',
        'staff',
        'super_admin',
        'provider_plus',
        'provider',
        'clinical_practice_assistant',
        'schedule_manager',
        'supervisor'
      ],
      allowSubCoordinator: true
    }
  },
  {
    path: '/admin/caseload-hub/events',
    name: 'CaseloadHubEvents',
    component: () => import('../views/admin/caseload-hub/CaseloadHubEventsView.vue'),
    meta: {
      requiresAuth: true,
      requiresRole: [
        'admin',
        'support',
        'staff',
        'super_admin',
        'provider_plus',
        'provider',
        'clinical_practice_assistant'
      ],
      allowSubCoordinator: true
    }
  },
  {
    path: '/admin/caseload-hub/calendar',
    name: 'CaseloadHubCalendar',
    component: () => import('../views/admin/caseload-hub/CaseloadHubCalendarView.vue'),
    meta: {
      requiresAuth: true,
      requiresRole: [
        'admin',
        'support',
        'staff',
        'super_admin',
        'provider_plus',
        'provider',
        'clinical_practice_assistant'
      ],
      allowSubCoordinator: true
    }
  },
  {
    path: '/admin/outreach-hub',
    name: 'OutreachHub',
    component: () => import('../views/admin/OutreachHubView.vue'),
    meta: {
      requiresAuth: true,
      requiresCapability: 'canAccessOutreach'
    }
  },
  {
    path: '/admin/settings',
    name: 'Settings',
    component: () => import('../views/admin/SettingsView.vue'),
    meta: { requiresAuth: true, requiresRole: ['admin'] }
  },
  {
    path: '/admin/support-tickets',
    name: 'SupportTicketsQueue',
    component: () => import('../views/admin/SupportTicketsQueueView.vue'),
    meta: {
      requiresAuth: true,
      requiresTicketDesk: true,
      platformCommandCenter: true
    }
  },
  {
    path: '/:organizationSlug/admin/support-tickets',
    name: 'OrganizationSupportTicketsQueueLegacy',
    redirect: (to) => `/${to.params.organizationSlug}/tickets`,
    meta: { requiresAuth: true, requiresTicketDesk: true, organizationSlug: true }
  },
  {
    path: '/tickets',
    name: 'TicketsQueue',
    component: () => import('../views/admin/SupportTicketsQueueView.vue'),
    meta: {
      requiresAuth: true,
      requiresTicketDesk: true,
      platformCommandCenter: true
    }
  },
  {
    path: '/:organizationSlug/tickets',
    name: 'OrganizationTicketsQueue',
    component: () => import('../views/admin/SupportTicketsQueueView.vue'),
    meta: { requiresAuth: true, requiresTicketDesk: true, organizationSlug: true }
  },
  {
    path: '/admin/escalations',
    name: 'EscalationsDesk',
    component: () => import('../views/admin/EscalationsDeskView.vue'),
    meta: {
      requiresAuth: true,
      requiresRole: [
        'admin',
        'support',
        'super_admin',
        'staff',
        'clinical_practice_assistant',
        'provider_plus'
      ]
    }
  },
  {
    path: '/:organizationSlug/admin/escalations',
    name: 'OrganizationEscalationsDesk',
    component: () => import('../views/admin/EscalationsDeskView.vue'),
    meta: {
      requiresAuth: true,
      requiresRole: [
        'admin',
        'support',
        'super_admin',
        'staff',
        'clinical_practice_assistant',
        'provider_plus'
      ],
      organizationSlug: true
    }
  },
  {
    path: '/admin/planned-outs',
    name: 'PlannedOuts',
    component: () => import('../views/admin/PlannedOutsView.vue'),
    meta: {
      requiresAuth: true,
      requiresRole: [
        'admin',
        'support',
        'super_admin',
        'staff',
        'clinical_practice_assistant',
        'provider_plus',
        'provider'
      ]
    }
  },
  {
    path: '/:organizationSlug/admin/planned-outs',
    name: 'OrganizationPlannedOuts',
    component: () => import('../views/admin/PlannedOutsView.vue'),
    meta: {
      requiresAuth: true,
      requiresRole: [
        'admin',
        'support',
        'super_admin',
        'staff',
        'clinical_practice_assistant',
        'provider_plus',
        'provider'
      ],
      organizationSlug: true
    }
  },
  // Redirect double-slug (e.g. /itsco/itsco/tickets) to single slug (/itsco/tickets)
  {
    path: '/:a/:b/tickets',
    name: 'OrganizationTicketsQueueRedirect',
    redirect: (to) => `/${to.params.a}/tickets`,
    meta: { requiresAuth: true, requiresTicketDesk: true }
  },
  {
    path: '/admin/faqs',
    name: 'FaqManagement',
    component: () => import('../views/admin/FaqManagementView.vue'),
    meta: { requiresAuth: true, requiresRole: ['admin', 'support', 'staff', 'super_admin'] }
  },
  {
    path: '/admin/communications',
    name: 'CommunicationsHub',
    component: () => import('../views/admin/CommunicationsCenterView.vue'),
    meta: {
      requiresAuth: true,
      requiresRole: ['admin', 'support', 'super_admin', 'clinical_practice_assistant', 'provider_plus']
    }
  },
  {
    path: '/admin/email-settings',
    name: 'AutomatedEmailSettings',
    component: () => import('../views/admin/AutomatedEmailSettingsView.vue'),
    meta: {
      requiresAuth: true,
      requiresRole: ['admin', 'super_admin']
    }
  },
  {
    path: '/admin/communications/feed',
    name: 'CommunicationsFeed',
    component: () => import('../views/admin/CommunicationsFeedView.vue'),
    meta: { requiresAuth: true, requiresRole: ['admin', 'support', 'super_admin', 'clinical_practice_assistant', 'schedule_manager', 'provider', 'staff'] }
  },
  {
    path: '/admin/marketing-campaigns',
    name: 'AgencyMarketingCampaigns',
    component: () => import('../views/admin/AgencyMarketingSplashAdminView.vue'),
    meta: { requiresAuth: true, requiresRole: ['admin', 'support', 'super_admin'] }
  },
  {
    path: '/admin/communications/sms',
    name: 'CommunicationsSms',
    redirect: (to) => ({
      path: '/admin/communications',
      query: {
        mode: 'home',
        channel: 'sms',
        ...(to.query.clientId ? { smsClientId: to.query.clientId } : {}),
        ...(to.query.contactId ? { smsContactId: to.query.contactId } : {})
      }
    }),
    meta: { requiresAuth: true, requiresRole: ['admin', 'support', 'super_admin', 'clinical_practice_assistant', 'schedule_manager', 'provider', 'staff'] }
  },
  {
    path: '/tools-aids',
    name: 'ToolsAids',
    component: () => import('../views/admin/ToolsAidsView.vue'),
    meta: { requiresAuth: true, requiresRole: NOTE_AID_EMPLOYEE_ROLES }
  },
  {
    path: '/admin/tools-aids',
    redirect: (to) => ({ path: '/tools-aids', query: to.query, hash: to.hash }),
    meta: { requiresAuth: true, requiresRole: NOTE_AID_EMPLOYEE_ROLES }
  },
  {
    path: '/admin/communications/messages',
    name: 'AdminMessages',
    redirect: (to) => ({ path: '/messages', query: { ...to.query } })
  },
  {
    path: '/admin/communications/chats',
    redirect: (to) => ({ path: '/messages', query: { ...to.query } })
  },
  {
    path: '/admin/communications/campaigns',
    name: 'AgencyCampaigns',
    component: () => import('../views/admin/AgencyCampaignsView.vue'),
    meta: { requiresAuth: true, requiresRole: ['admin', 'support', 'staff', 'super_admin', 'school_staff', 'provider', 'clinical_practice_assistant', 'supervisor', 'schedule_manager'] }
  },
  {
    path: '/admin/contacts',
    name: 'Contacts',
    component: () => import('../views/admin/ContactsView.vue'),
    meta: { requiresAuth: true, requiresRole: ['admin', 'support', 'staff', 'super_admin', 'provider', 'provider_plus', 'clinical_practice_assistant', 'schedule_manager'] }
  },
  {
    path: '/admin/communications/thread/:userId/:clientId',
    redirect: (to) => ({
      path: '/admin/communications',
      query: { mode: 'home', channel: 'sms', smsClientId: to.params.clientId }
    })
  },
  {
    path: '/admin/schedule-approvals',
    name: 'OfficeScheduleApprovals',
    redirect: (to) => ({
      path: '/admin/office-approvals',
      query: { ...to.query, tab: to.query?.tab || 'booking' }
    })
  },
  {
    path: '/admin/external-calendar-audit',
    name: 'ExternalCalendarAudit',
    component: () => import('../views/admin/ExternalCalendarAuditView.vue'),
    meta: { requiresAuth: true, requiresRole: 'schedule_manager' }
  },
  {
    path: '/admin/booking-conflict-resolver',
    name: 'OfficeBookingConflictResolver',
    component: () => import('../views/admin/OfficeBookingConflictResolverView.vue'),
    meta: { requiresAuth: true, requiresRole: 'schedule_manager' }
  },
  {
    path: '/admin/schedule-audit',
    name: 'OfficeScheduleAudit',
    component: () => import('../views/admin/OfficeScheduleAuditView.vue'),
    meta: { requiresAuth: true, requiresRole: 'schedule_manager' }
  },
  {
    path: '/admin/office-coverage-flags',
    name: 'OfficeCoverageFlags',
    component: () => import('../views/admin/OfficeCoverageFlagsView.vue'),
    meta: { requiresAuth: true, requiresRole: 'schedule_manager' }
  },
  {
    path: '/admin/admin-meetings',
    name: 'AdminMeetingsLog',
    component: () => import('../views/admin/AdminMeetingsLogView.vue'),
    meta: {
      requiresAuth: true,
      requiresRole: ['admin', 'support', 'staff', 'super_admin', 'provider_plus', 'assistant_admin', 'clinical_practice_assistant']
    }
  },
  {
    path: '/admin/office-approvals',
    name: 'OfficeApprovals',
    component: () => import('../views/admin/OfficeApprovalsView.vue'),
    meta: {
      requiresAuth: true,
      requiresRole: ['admin', 'support', 'super_admin', 'clinical_practice_assistant', 'provider_plus', 'staff', 'schedule_manager']
    }
  },
  {
    path: '/admin/school-approvals',
    name: 'SchoolApprovals',
    component: () => import('../views/admin/SchoolApprovalsView.vue'),
    meta: {
      requiresAuth: true,
      requiresRole: ['admin', 'support', 'super_admin', 'clinical_practice_assistant', 'provider_plus', 'staff', 'schedule_manager']
    }
  },
  {
    path: '/admin/provider-availability',
    name: 'ProviderAvailabilityDashboard',
    component: () => import('../views/admin/ProviderAvailabilityDashboardView.vue'),
    meta: { requiresAuth: true, requiresRole: ['admin', 'support', 'staff', 'super_admin', 'clinical_practice_assistant', 'schedule_manager', 'provider_plus'] }
  },
  {
    path: '/admin/school-clients',
    name: 'SchoolClients',
    component: () => import('../views/admin/SchoolClientsView.vue'),
    meta: { requiresAuth: true, requiresRole: ['admin', 'staff', 'super_admin'] }
  },
  {
    path: '/admin/client-onboarding',
    name: 'ClientOnboardingWorkspace',
    component: () => import('../views/admin/ClientOnboardingWorkspaceView.vue'),
    meta: { requiresAuth: true, requiresRole: ['admin', 'staff', 'support', 'super_admin', 'clinical_practice_assistant', 'provider_plus'] }
  },
  {
    path: '/provider/client-onboarding',
    name: 'ProviderClientOnboarding',
    component: () => import('../views/provider/ProviderClientOnboardingView.vue'),
    meta: {
      requiresAuth: true,
      requiresRole: ['provider', 'provider_plus', 'intern', 'supervisor']
    }
  },
  {
    path: '/admin/school-digital-intakes',
    name: 'SchoolPortalDigitalIntakes',
    redirect: () => ({ path: '/dashboard' }),
    meta: { requiresAuth: true }
  },
  {
    path: '/admin/school-staff-accounts',
    name: 'SchoolStaffAccounts',
    component: () => import('../views/admin/SchoolStaffAccountsView.vue'),
    meta: { requiresAuth: true, requiresRole: SCHEDULE_HUB_ROLES }
  },
  {
    path: '/admin/school-referral-hub',
    name: 'SchoolReferralHub',
    component: () => import('../views/school/SchoolReferralHubView.vue'),
    meta: { requiresAuth: true, requiresRole: SCHEDULE_HUB_ROLES }
  },
  {
    path: '/admin/master-school-form',
    name: 'MasterSchoolForm',
    component: () => import('../views/school/MasterSchoolFormView.vue'),
    meta: { requiresAuth: true, requiresRole: SCHEDULE_HUB_ROLES }
  },
  {
    path: '/admin/master-office-form',
    name: 'MasterOfficeForm',
    component: () => import('../views/admin/MasterOfficeFormView.vue'),
    meta: { requiresAuth: true, requiresRole: SCHEDULE_HUB_ROLES }
  },
  {
    path: '/admin/master-office-paper',
    name: 'MasterOfficePaper',
    component: () => import('../views/admin/MasterOfficePaperView.vue'),
    meta: { requiresAuth: true, requiresRole: SCHEDULE_HUB_ROLES }
  },
  {
    path: '/admin/master-channel-form/:channel',
    name: 'MasterChannelForm',
    component: () => import('../views/admin/MasterChannelFormView.vue'),
    meta: { requiresAuth: true, requiresRole: SCHEDULE_HUB_ROLES }
  },
  {
    path: '/admin/skill-builders-availability',
    name: 'SkillBuildersAvailability',
    component: () => import('../views/admin/SkillBuildersAvailabilityView.vue'),
    meta: { requiresAuth: true, requiresRole: 'schedule_manager', allowSubCoordinator: true }
  },
  {
    path: '/admin/skill-builders-program-events',
    redirect: (to) => ({
      path: '/admin/program-events',
      query: to.query,
      hash: to.hash
    }),
    meta: {
      requiresAuth: true,
      requiresRole: SKILL_BUILDERS_PROGRAM_EVENTS_ROLES,
      allowSubCoordinator: true
    }
  },
  {
    path: '/admin/program-events',
    name: 'SkillBuildersProgramsEvents',
    component: () => import('../views/admin/SkillBuildersProgramsEventsView.vue'),
    meta: {
      requiresAuth: true,
      requiresRole: SKILL_BUILDERS_PROGRAM_EVENTS_ROLES,
      allowSubCoordinator: true
    }
  },
  {
    path: '/admin/skill-builders-client-management',
    name: 'SkillBuildersClientManagement',
    component: () => import('../views/admin/SkillBuildersClientManagementView.vue'),
    meta: { requiresAuth: true, requiresRole: 'schedule_manager', allowSubCoordinator: true }
  },
  {
    path: '/admin/skill-builders-my-availability',
    name: 'SkillBuildersMyAvailability',
    component: () => import('../views/admin/SkillBuildersProviderAvailabilityView.vue'),
    meta: {
      requiresAuth: true,
      requiresRole: SKILL_BUILDERS_PROGRAM_EVENTS_ROLES,
      allowSubCoordinator: true
    }
  },
  {
    path: '/admin/documents',
    name: 'DocumentsLibrary',
    component: () => import('../views/admin/DocumentsLibraryView.vue'),
    meta: { requiresAuth: true, requiresRole: ['admin', 'support', 'super_admin'], requiresCapability: 'canSignDocuments' }
  },
  {
    path: '/admin/contracts',
    name: 'ContractGenerator',
    component: () => import('../views/admin/ContractGeneratorView.vue'),
    meta: { requiresAuth: true, requiresRole: ['admin', 'support', 'super_admin'], requiresCapability: 'canManageHiring' }
  },
  {
    path: '/admin/unassigned-documents',
    name: 'UnassignedDocuments',
    component: () => import('../views/admin/UnassignedDocumentsView.vue'),
    meta: { requiresAuth: true, requiresRole: ['admin', 'support', 'super_admin', 'staff'], requiresCapability: 'canSignDocuments' }
  },
  {
    path: '/admin/documents/new',
    name: 'DocumentTemplateCreate',
    component: () => import('../views/admin/DocumentTemplateEditorView.vue'),
    meta: { requiresAuth: true, requiresRole: ['admin', 'support', 'super_admin'], requiresCapability: 'canSignDocuments' }
  },
  {
    path: '/admin/documents/:templateId/edit',
    name: 'DocumentTemplateEdit',
    component: () => import('../views/admin/DocumentTemplateEditorView.vue'),
    meta: { requiresAuth: true, requiresRole: ['admin', 'support', 'super_admin'], requiresCapability: 'canSignDocuments' }
  },
  {
    path: '/admin/letterheads',
    name: 'LetterheadsLibrary',
    component: () => import('../views/admin/LetterheadsLibraryView.vue'),
    meta: { requiresAuth: true, requiresRole: ['admin', 'support', 'super_admin'], requiresCapability: 'canSignDocuments' }
  },
  {
    path: '/admin/agency-progress',
    name: 'AgencyProgress',
    component: () => import('../views/admin/AgencyProgressDashboard.vue'),
    meta: {
      requiresAuth: true,
      requiresRole: ['admin', 'support', 'super_admin', 'clinical_practice_assistant', 'provider_plus']
    }
  },
  {
    path: '/admin/audit-center',
    name: 'AuditCenter',
    component: () => import('../views/admin/AuditCenterView.vue'),
    meta: { requiresAuth: true, requiresRole: ['admin', 'support'] }
  },
  {
    path: '/admin/agencies/:agencyId/progress',
    name: 'AgencyProgressById',
    component: () => import('../views/admin/AgencyProgressDashboard.vue'),
    meta: { requiresAuth: true, requiresRole: ['admin', 'support'] }
  },
  {
    path: '/admin/agencies',
    name: 'Agencies',
    redirect: '/admin/settings?tab=agencies'
  },
  {
    path: '/admin/notifications',
    name: 'Notifications',
    redirect: (to) => ({ path: '/notifications', query: { ...to.query, scope: 'managed' } }),
    meta: { requiresAuth: true, requiresRole: ['admin', 'support', 'provider', 'staff', 'school_staff'] }
  },
  {
    path: '/admin/payroll/reports',
    name: 'PayrollReports',
    component: () => import('../views/admin/PayrollReportsView.vue'),
    meta: { requiresAuth: true, requiresCapability: 'canManagePayroll' }
  },
  {
    path: '/admin/receivables',
    name: 'Receivables',
    component: () => import('../views/admin/ReceivablesView.vue'),
    meta: { requiresAuth: true, requiresCapability: 'canManagePayroll' }
  },
  {
    path: '/admin/billing-reports',
    name: 'BillingReports',
    component: () => import('../views/admin/BillingReportsView.vue'),
    meta: { requiresAuth: true, requiresCapability: 'canManagePayroll' }
  },
  {
    path: '/admin/learning-billing',
    name: 'LearningBillingDesk',
    component: () => import('../views/admin/LearningBillingDeskView.vue'),
    meta: { requiresAuth: true, requiresRole: ['admin', 'support', 'staff', 'super_admin', 'clinical_practice_assistant'] }
  },
  {
    path: '/admin/billing-policy-rules',
    name: 'BillingPolicyRulesEngine',
    component: () => import('../views/admin/BillingPolicyRulesEngineView.vue'),
    meta: { requiresAuth: true, requiresRole: ['admin', 'support', 'staff', 'super_admin'] }
  },
  {
    path: '/admin/revenue',
    name: 'PlatformRevenue',
    component: () => import('../views/admin/PlatformRevenueView.vue'),
    meta: { requiresAuth: true, requiresRole: ['super_admin'] }
  },
  {
    path: '/admin/executive-report',
    name: 'ExecutiveReport',
    component: () => import('../views/admin/ExecutiveReportView.vue'),
    meta: { requiresAuth: true, requiresRole: ['super_admin'] }
  },
  {
    path: '/admin/usage-analytics',
    name: 'UsageAnalytics',
    component: () => import('../views/admin/UsageAnalyticsView.vue'),
    meta: { requiresAuth: true, requiresRole: ['super_admin'] }
  },
  {
    path: '/admin/payroll/wizard/:periodId?',
    name: 'PayrollWizard',
    component: () => import('../views/admin/PayrollWizardView.vue'),
    meta: { requiresAuth: true, requiresCapability: 'canManagePayroll' }
  },
  {
    path: '/admin/payroll/pending',
    name: 'PayrollPendingSubmissions',
    component: () => import('../views/admin/PayrollPendingSubmissionsView.vue'),
    meta: { requiresAuth: true, requiresCapability: 'canManagePayroll' }
  },
  {
    path: '/admin/payroll',
    name: 'Payroll',
    component: () => import('../views/admin/PayrollView.vue'),
    meta: { requiresAuth: true, requiresCapability: 'canManagePayroll' }
  },
  {
    path: '/admin/expenses',
    name: 'Expenses',
    component: () => import('../views/admin/ExpensesView.vue'),
    meta: { requiresAuth: true, requiresCapability: 'canManagePayroll' }
  },
  {
    path: '/admin/gear-inventory',
    name: 'GearInventory',
    component: () => import('../views/admin/GearInventoryView.vue'),
    meta: {
      requiresAuth: true,
      requiresRole: ['admin', 'super_admin', 'support', 'staff', 'clinical_practice_assistant', 'provider_plus']
    }
  },
  {
    path: '/admin/providers',
    name: 'ProviderDirectory',
    component: () => import('../views/admin/ProviderDirectoryView.vue'),
    meta: { requiresAuth: true, requiresRole: ['admin', 'support'] }
  },
  {
    path: '/admin/credentialing',
    name: 'AgencyCredentialing',
    component: () => import('../views/admin/AgencyCredentialingView.vue'),
    meta: { requiresAuth: true, requiresCapability: 'canManageCredentialing' }
  },
  {
    path: '/admin/hiring/preview',
    name: 'HirePacketPreview',
    component: () => import('../views/admin/HirePacketPreviewView.vue'),
    meta: { requiresAuth: true, requiresCapability: 'canManageHiring' }
  },
  {
    path: '/admin/hiring',
    name: 'HiringDashboard',
    component: () => import('../views/admin/HiringWorkspaceView.vue'),
    meta: { requiresAuth: true, requiresCapability: 'canManageHiring' }
  },
  {
    path: '/admin/hiring/applicants',
    name: 'HiringCandidates',
    component: () => import('../views/admin/HiringWorkspaceView.vue'),
    meta: { requiresAuth: true, requiresCapability: 'canManageHiring' }
  },
  {
    path: '/admin/hiring/people/:userId/packages',
    name: 'HirePackages',
    component: () => import('../views/admin/HirePackagesView.vue'),
    meta: { requiresAuth: true, requiresCapability: 'canManageHiring' }
  },
  {path:'/admin/hiring/onboarding-library',name:'OnboardingWorkbench',component:()=>import('../views/admin/OnboardingWorkbenchView.vue'),meta:{requiresAuth:true,requiresCapability:'canManageHiring'}},
  {
    path: '/admin/hiring/start-pre-hire/:userId',
    name: 'StartPreHire',
    component: () => import('../views/admin/StartPreHireView.vue'),
    meta: { requiresAuth: true, requiresCapability: 'canManageHiring' }
  },
  {
    path: '/admin/pre-hire',
    name: 'PreHire',
    component: () => import('../views/admin/PreHireView.vue'),
    meta: { requiresAuth: true, requiresCapability: 'canManageHiring' }
  },
  {
    path: '/admin/onboarding',
    name: 'OnboardingAdmin',
    component: () => import('../views/admin/OnboardingAdminView.vue'),
    meta: { requiresAuth: true, requiresCapability: 'canManageHiring' }
  },
  {
    path: '/admin/careers',
    name: 'Careers',
    redirect: '/admin/careers/jobs',
    meta: { requiresAuth: true, requiresCapability: 'canManageHiring' }
  },
  {
    path: '/admin/careers/page',
    name: 'CareersPageSettings',
    component: () => import('../views/admin/CareersPageSettingsView.vue'),
    meta: { requiresAuth: true, requiresCapability: 'canManageHiring' }
  },
  {
    path: '/admin/careers/jobs',
    name: 'JobPostings',
    component: () => import('../views/admin/JobPostingsView.vue'),
    meta: { requiresAuth: true, requiresCapability: 'canManageHiring' }
  },
  {
    path: '/admin/employee-relations',
    name: 'EmployeeRelations',
    component: () => import('../views/admin/EmployeeRelationsView.vue'),
    meta: { requiresAuth: true, requiresCapability: 'canManageHiring' }
  },
  {
    path: '/admin/employee-evaluations',
    name: 'EmployeeEvaluations',
    component: () => import('../views/admin/EmployeeEvaluationsView.vue'),
    meta: { requiresAuth: true, requiresCapability: 'canManageHiring' }
  },
  {
    path: '/admin/interview-hub',
    name: 'InterviewHub',
    component: () => import('../views/admin/InterviewHubView.vue'),
    meta: { requiresAuth: true, requiresCapability: 'canManageHiring' }
  },
  {
    path: '/admin/availability-intake',
    name: 'AvailabilityIntake',
    component: () => import('../views/admin/AvailabilityIntakeView.vue'),
    meta: { requiresAuth: true, requiresRole: ['admin', 'support', 'super_admin', 'clinical_practice_assistant', 'provider_plus', 'staff'] }
  },
  {
    path: '/notifications',
    name: 'SupervisorNotifications',
    component: () => import('../views/NotificationsHubView.vue'),
    meta: { requiresAuth: true }
  },
  {
    path: '/notifications/team',
    name: 'TeamNotifications',
    redirect: (to) => ({ path: '/notifications', query: { ...to.query, scope: 'team' } }),
    meta: { requiresAuth: true, requiresRole: 'supervisor_or_cpa' }
  },
  {
    path: '/admin/find-providers',
    name: 'AdminFindProviders',
    component: () => import('../views/FindProviderWorkspaceView.vue'),
    meta: { requiresAuth: true, requiresRole: ['admin', 'support', 'super_admin', 'clinical_practice_assistant', 'provider_plus', 'supervisor'] }
  },
  {
    path: '/supervisor/availability-lab',
    name: 'SupervisorAvailabilityLab',
    component: () => import('../views/FindProviderWorkspaceView.vue'),
    meta: { requiresAuth: true, requiresRole: ['supervisor'] }
  },
  {
    path: '/tracks',
    name: 'Tracks',
    redirect: '/my-learning'
  },
  {
    path: '/my-learning',
    name: 'MyLearning',
    component: () => import('../views/MyLearningView.vue'),
    meta: { requiresAuth: true, requiresCapability: 'canViewTraining' }
  },
  {
    path: '/training-focuses/:id',
    name: 'TrainingFocusLaunch',
    redirect: (to) => ({ path: '/my-learning', query: { focusId: to.params.id } })
  },
  {
    path: '/tasks',
    name: 'Tasks',
    component: () => import('../views/TasksView.vue'),
    meta: { requiresAuth: true }
  },
  {
    path: '/tasks/projects/:projectId',
    name: 'TaskProject',
    component: () => import('../views/ProjectWorkspaceView.vue'),
    meta: { requiresAuth: true }
  },
  {
    path: '/tasks/lists/:listId',
    name: 'SharedListWorkspace',
    component: () => import('../views/SharedListWorkspaceView.vue'),
    meta: { requiresAuth: true }
  },
  {
    path: '/tasks/documents/:taskId/sign',
    name: 'DocumentSigning',
    component: () => import('../views/DocumentSigningView.vue'),
    meta: { requiresAuth: true, requiresCapability: 'canSignDocuments' }
  },
  {
    path: '/tasks/documents/:taskId/review',
    name: 'DocumentReview',
    component: () => import('../views/DocumentSigningView.vue'),
    meta: { requiresAuth: true, requiresCapability: 'canSignDocuments' }
  },
  {
    path: '/tasks/documents/:taskId/print',
    name: 'DocumentPrint',
    component: () => import('../views/LetterPrintView.vue'),
    meta: { requiresAuth: true, requiresCapability: 'canSignDocuments' }
  },
  {
    path: '/onboarding',
    name: 'OnboardingChecklist',
    component: () => import('../views/OnboardingChecklistView.vue'),
    meta: { requiresAuth: true }
  },
  {
    path: '/account-info',
    name: 'AccountInfo',
    redirect: '/dashboard?tab=my&my=account',
    meta: { requiresAuth: true }
  },
  {
    path: '/passwordless-login',
    name: 'PasswordlessLogin',
    component: () => import('../views/PasswordlessLoginView.vue'),
    meta: { requiresGuest: true }
  },
  {
    path: '/passwordless-login/:token',
    name: 'PasswordlessTokenLogin',
    component: () => import('../views/PasswordlessTokenLoginView.vue'),
    meta: { requiresGuest: true }
  },
  {
    path: '/demo-launch',
    name: 'DemoLaunch',
    component: () => import('../views/DemoLaunchView.vue'),
    meta: { requiresAuth: false, requiresGuest: false }
  },
  {
    path: '/itsco/hiring-test',
    alias: '/hiring-test',
    name: 'ItscoHiringRehearsalGuest',
    component: () => import('../views/public/HiringRehearsalGuestView.vue'),
    meta: { requiresGuest: false, isPublicPortal: true }
  },
  {
    path: '/pre-hire/:token',
    name: 'CandidatePreHirePortal',
    component: () => import('../views/CandidatePreHirePortalView.vue'),
    meta: { requiresGuest: false, isPublicPortal: true }
  },
  {
    path: '/pre-hire/:token/print/:itemKey',
    name: 'CandidatePreHirePrint',
    component: () => import('../views/CandidatePreHirePrintView.vue'),
    meta: { requiresGuest: false, isPublicPortal: true }
  },
  {
    path: '/pre-hire/:token/module/:id',
    name: 'CandidatePreHireModule',
    component: () => import('../views/ModuleView.vue'),
    meta: { requiresGuest: false, isPublicPortal: true, isPrehireModule: true }
  },
  {
    path: '/reset-password/:token',
    name: 'ResetPassword',
    component: () => import('../views/ResetPasswordView.vue'),
    meta: { requiresGuest: true }
  },
  {
    path: '/pending-completion',
    name: 'PendingCompletion',
    component: () => import('../views/PendingCompletionView.vue'),
    meta: { requiresAuth: true }
  },
  {
    path: '/on-demand-training',
    name: 'OnDemandTrainingLibrary',
    redirect: { path: '/my-learning', query: { learning: 'on-demand' } }
  },
  {
    path: '/on-demand-training/modules/:id',
    name: 'OnDemandModuleView',
    component: () => import('../components/on-demand/OnDemandModuleViewer.vue'),
    meta: { requiresAuth: true, requiresApprovedEmployee: true, requiresCapability: 'canViewTraining' }
  },
  {
    path: '/',
    redirect: () => {
      if (isQuickViewHost()) return { name: 'QuickViewLauncher' };
      const authStore = useAuthStore();
      if (authStore.isAuthenticated) return getDashboardRoute();
      if (isPlatformWorkspaceHost(window.location.hostname)) return '/login';
      const slug = getDefaultOrganizationSlug();
      return slug ? `/${slug}/dashboard` : '/login';
    }
  }
];

addSchoolCareBridgeWorkflowAliases(routes);
routes.unshift({
  path: '/p/sstc/:section(features|how-it-works|groups|tour|pricing|faq|about|contact)?',
  name: 'SummitStatsWebsite',
  component: () => import('../views/public/SummitStatsWebsiteEntry.vue'),
  meta: {requiresGuest: false, publicMarketingHub: true, publicMarketingTitle: 'Summit Stats Team Challenge'}
});

const router = createRouter({
  history: publicDomainHistory(createWebHistory(), window.location.hostname),
  routes,
  scrollBehavior(to, from, savedPosition) {
    if (savedPosition) return savedPosition;
    if (to.hash) return { el: to.hash };
    if (preservesClientChartScroll(to, from)) return false;
    return { left: 0, top: 0 };
  }
});

const getStoredUserAgencies = () => {
  try {
    const stored = JSON.parse(localStorage.getItem('userAgencies') || '[]');
    return Array.isArray(stored) ? stored : [];
  } catch {
    return [];
  }
};

const getSchoolStaffPortalSlugs = (agencyStore, authStore) => {
  const fromStore = agencyStore.userAgencies?.value || agencyStore.userAgencies;
  const agencies = Array.isArray(fromStore) && fromStore.length > 0 ? fromStore : getStoredUserAgencies();
  return getSchoolStaffPortalSlugsFromAgencies(agencies);
};

const userHasSlugAccess = (slug, agencyStore, authStore) => {
  if (!slug) return false;
  const fromStore = agencyStore.userAgencies?.value || agencyStore.userAgencies;
  const agencies = Array.isArray(fromStore) && fromStore.length > 0 ? fromStore : getStoredUserAgencies();

  // Some records use `portal_url` as the slug-ish value
  if (namedMembership(agencies, slug)) return true;
  // Supervisors can access their supervisees' school portals
  const superviseeSlugs = agencyStore.superviseePortalSlugs?.value ?? agencyStore.superviseePortalSlugs ?? [];
  if (Array.isArray(superviseeSlugs) && superviseeSlugs.includes(slug)) return true;
  return false;
};

const getSlugAwarePath = (targetPath, to, authStore) => {
  if (!targetPath) return targetPath;
  const path = targetPath.startsWith('/') ? targetPath : `/${targetPath}`;
  if (!authStore.isAuthenticated || authStore.user?.role === 'super_admin') return path;
  const slug =
    (to.meta.organizationSlug && typeof to.params.organizationSlug === 'string' && to.params.organizationSlug) ||
    getDefaultOrganizationSlug();
  if (!slug) return path;
  try {
    const brandingStore = useBrandingStore();
    if (isPortalHostSlugRedundantInPath(brandingStore, slug)) return path;
  } catch {
    /* ignore */
  }
  if (path.startsWith(`/${slug}/`)) return path;
  return `/${slug}${path}`;
};

const hasSubCoordinatorAccess = (userLike) => {
  const u = userLike || {};
  return (
    u.has_skill_builder_coordinator_access === true ||
    u.has_skill_builder_coordinator_access === 1 ||
    u.has_skill_builder_coordinator_access === '1'
  );
};

/**
 * Backoffice roles (and sub-coordinators) should be able to reach Skill Builders
 * tooling routes even when the tenant-level SB feature flag is off. Backend
 * authorization already allows these roles/flags as a bypass; the router guard
 * should not hard-redirect them away from pages like `/admin/program-events`.
 */
const hasSkillBuildersToolingBypass = (userLike) => {
  const u = userLike || {};
  const r = String(u?.role || '').toLowerCase();
  if (['super_admin', 'admin', 'staff', 'support', 'clinical_practice_assistant', 'provider_plus'].includes(r)) return true;
  return hasSubCoordinatorAccess(u);
};

// --- Navigation loop breaker -------------------------------------------------
// A stale/invalid session (e.g. a token minted before a role change) can put the
// guards below into a redirect loop — classically login <-> dashboard — which
// white-screens the app and forces users to manually clear cookies to recover.
// This tripwire counts how often beforeEach runs in a short window; a redirect
// loop re-enters beforeEach far more often than any legitimate flow.
//
// IMPORTANT: right after a successful login the app can legitimately hop several
// times (slug strip/prefix, agency sync, summit/work surface). If we clearAuth
// during that window we create the 401 spam the breaker was meant to stop.
const NAV_LOOP_WINDOW_MS = 4000;
const NAV_LOOP_LIMIT = 18;          // above real post-login chains; still catches tight loops
const NAV_LOOP_COOLDOWN_MS = 8000;  // don't re-trip immediately after recovering
const NAV_LOOP_FRESH_LOGIN_MS = 30000;
let _navBeforeEachHits = [];
let _navLoopBrokenAt = 0;
let _navLoopRecentHops = [];

function isFreshLoginWindow(now = Date.now()) {
  try {
    if (sessionStorage.getItem('justLoggedIn') !== 'true') return false;
    const loggedInAt = Number(sessionStorage.getItem('justLoggedInAt') || 0);
    return loggedInAt > 0 && (now - loggedInAt) < NAV_LOOP_FRESH_LOGIN_MS;
  } catch {
    return false;
  }
}

router.beforeEach(async (to, from, next) => {
  const navigation = beginOrganizationNavigation();
  if (to.query.item === 'auricwell-transition' && to.path.endsWith('/admin/settings')) { next({ path: '/practice-transition', replace: true }); return; }
  // A guest payment capability does not use the visitor's application identity.
  if (to.name === 'EmploymentNotice') { next(); return; }
  if (to.meta.guestPaymentSurface === true || to.meta.tutoringGuest === true) { next(); return; }
  if(/^\/mobile(?:\/|$)/.test(to.path)){window.location.replace(to.fullPath);next(false);return;}
  // /logout (flat or under an org slug) is an action, not a page. Sign out through the
  // same path as the Sign out buttons; authStore.logout performs the hard redirect itself.
  if (/(^|\/)logout\/?$/.test(to.path)) {
    next(false);
    await useAuthStore().logout('user_logout', { skipStatusPrompt: true });
    return;
  }

  const legacyFamilyAuth=useAuthStore();
  const familyDestination=legacyFamilyPortalDestination({hostname:window.location.hostname,fullPath:to.fullPath,
    authenticated:legacyFamilyAuth.isAuthenticated,role:legacyFamilyAuth.user?.role});
  if(familyDestination){window.location.replace(familyDestination);next(false);return;}

  const auricwellDestination = auricwellLoginDestination(to.fullPath);
  if (auricwellDestination) { window.location.assign(auricwellDestination); next(false); return; }
  // The Auricwell Google bridge must verify the new cookie through LoginView's
  // existing completeGoogleLogin flow, even if this host has an older identity.
  if (isLoginEntryRoute(to) && to.query.workspace === 'auricwell' && String(to.query.sso) === '1') { next(); return; }

  const officeEntry = officeKioskEntryRedirect(window.location.hostname, to.path);
  if (officeEntry) {
    next({ path: officeEntry, replace: true });
    return;
  }
  // Office devices use their own setup code and cookie, independent of staff sessions.
  if (to.name === 'OfficeKiosk' || to.name === 'KioskWelcome') {
    next();
    return;
  }
  const authStore = useAuthStore();
  const brandingStore = useBrandingStore();
  const agencyStore = useAgencyStore();
  const organizationStore = useOrganizationStore();

  let cookieBootstrapAttempted = false;
  const tryBootstrapAuthFromCookie = async () => {
    if (cookieBootstrapAttempted) return authStore.isAuthenticated;
    const isSsoHandoff = String(to.query?.sso || '') === '1';
    if (authStore.isAuthenticated && !isSsoHandoff) return true;
    cookieBootstrapAttempted = true;
    const bootstrapIsCurrent = captureOrganizationNavigation(authStore, navigation);
    try {
      const resp = await api.get('/users/me', {
        ...(isSsoHandoff ? { params: { loginBootstrap: '1' } } : {}),
        cookieAuthOnly: true,
        skipStoredAgency: true,
        skipGlobalLoading: true,
        skipAuthRedirect: true,
        timeout: 20000
      });
      if (!bootstrapIsCurrent()) return authStore.isAuthenticated;
      const raw = resp?.data || null;
      const { loginBootstrap, ...u } = raw && typeof raw === 'object' ? raw : {};
      if (!u || (!u.id && !u.email)) return false;
      const nextSessionId = loginBootstrap?.sessionId || localStorage.getItem('sessionId') || null;
      if (isSsoHandoff) {
        authStore.clearAuth();
      }
      authStore.setAuth(null, u, nextSessionId);
      if (Array.isArray(loginBootstrap?.agencies)) {
        agencyStore.applyLoginAgencies(loginBootstrap.agencies);
      }
      if (loginBootstrap?.security && nextSessionId) {
        startActivityTracking({
          bootstrap: { ...loginBootstrap.security, userId: u.id, sessionId: nextSessionId }
        }).catch(() => {});
      }
      if (isSsoHandoff) {
        signalFreshLogin();
        const orgSlug = String(to.query?.ssoOrg || to.params?.organizationSlug || '').trim().toLowerCase();
        if (orgSlug) setRememberedGoogleLogin({
          username: u.username || u.email,
          orgSlug,
          displayName: [u.firstName || u.first_name, u.lastName || u.last_name].filter(Boolean).join(' '),
          loginHint: u.email || u.username
        });
      }
      return true;
    } catch {
      return false;
    }
  };

  // SSO is a one-time login handoff, not a persistent navigation filter.
  // Consume it before any early-return surface; otherwise copied query strings
  // re-bootstrap auth and reopen the login briefing on every click.
  const ssoArrival = await consumeSsoHandoff(to, tryBootstrapAuthFromCookie);
  if (!captureOrganizationNavigation(authStore, navigation)()) return next(false);
  if (ssoArrival) {
    next(ssoArrival);
    return;
  }

  // Superadmin cross-host brand switch: consume one-time `bs` handoff before auth guards.
  // Cookies/localStorage do not carry across custom domains; this restores the session on the destination host.
  {
    const handoffToken = typeof to.query?.bs === 'string' ? String(to.query.bs).trim() : '';
    if (handoffToken) {
      const nextQuery = { ...to.query };
      delete nextQuery.bs;
      try {
        {
          // A handoff represents the source session even if this host has an older login.
          const host =
            typeof window !== 'undefined'
              ? String(window.location.hostname || '').toLowerCase()
              : '';
          const { data } = await api.post(
            '/auth/brand-switch/consume',
            { handoffToken, ...(host ? { targetHost: host } : {}) },
            { skipGlobalLoading: true, skipAuthRedirect: true }
          );
          if (data?.user) {
            if (Array.isArray(data.agencies) && data.agencies.length) {
              try {
                localStorage.setItem('userAgencies', JSON.stringify(data.agencies));
              } catch {
                /* ignore */
              }
              data.user.agencyIds = data.agencies;
            }
            authStore.setAuth(data.token || null, data.user, data.sessionId || null);
            try {
              sessionStorage.setItem('justLoggedIn', 'true');
              sessionStorage.setItem('justLoggedInAt', String(Date.now()));
            } catch {
              /* ignore */
            }
            signalFreshLogin();
          }
        }
      } catch {
        // Fall through — requiresAuth may send the user to login.
      }
      next({
        path: to.path,
        query: nextQuery,
        hash: to.hash,
        replace: true
      });
      return;
    }
  }

  if (isFundthredHost(window.location.hostname) && to.name === 'Login' && to.query.product !== 'fundthred') {
    next({ ...fundthredLoginLocation(to.query.redirect), replace: true }); return;
  }
  if (to.meta.plotlineSupport) { next(); return; }
  if (to.meta.plotlineEntry) {
    await tryBootstrapAuthFromCookie();
    if (!captureOrganizationNavigation(authStore, navigation)()) return next(false);
    if (authStore.isAuthenticated && to.name === 'PlotlineCompany') {
      const rows = agencyStore.userAgencies?.length ? agencyStore.userAgencies : authStore.user?.agencies;
      const target = activeMemberships(rows).find(org => Number(org.id) === Number(to.params.agencyId));
      agencyStore.setNavigationSlug(target?.portal_url || target?.slug);
      if (target) agencyStore.setCurrentAgency(target);
    }
    if(to.meta.requiresAuth && !authStore.isAuthenticated){next({path:'/login',query:{redirect:to.fullPath,product:'plotline'},replace:true});return;}
    if (authStore.isAuthenticated && authStore.user?.requiresPasswordChange === true) {
      next({ path: '/change-password', query: { redirect: '/plotline/app' }, replace: true }); return;
    }
    next(); return;
  }
  if (to.meta.noteworthyEntry) {
    await tryBootstrapAuthFromCookie();
    if (to.meta.requiresAuth && !authStore.isAuthenticated) {
      next({ ...fundthredLoginLocation(to.fullPath), replace: true }); return;
    }
    if (authStore.isAuthenticated && authStore.user?.requiresPasswordChange === true) {
      next({ path: '/change-password', query: { redirect: to.meta.requiresAuth ? to.fullPath : '/fundthred/noteworthy/app' }, replace: true }); return;
    }
    // Tenant and owner/employee authorization is checked by the workspace APIs.
    next(); return;
  }
  if (to.meta.fundthredEntry) {
    await tryBootstrapAuthFromCookie();
    if (authStore.isAuthenticated && authStore.user?.requiresPasswordChange === true) {
      next({ path: '/change-password', query: { redirect: '/fundthred/app' }, replace: true }); return;
    }
    next(); return;
  }
  // Keep links emitted by the shared school components on the SchoolCareBridge surface.
  if (isSchoolCareBridgePath(from.path) && !isSchoolCareBridgePath(to.path)) {
    if (['OrganizationDashboard', 'OrganizationLogin'].includes(String(to.name)) && to.params.organizationSlug) {
      next({ path: schoolCareBridgePath(String(to.params.organizationSlug)), query: to.query, hash: to.hash, replace: true }); return;
    }
    const school = String(from.params.organizationSlug || '');
    const mapped = schoolCareBridgeWorkflowPath(to.path, school);
    if (mapped) { next({ path: mapped, query: to.query, hash: to.hash, replace: true }); return; }
    if (to.path === '/login') { next({ path: schoolCareBridgePath(school), query: to.query, replace: true }); return; }
  }
  if (to.meta.schoolCareBridgeEntry) {
    await tryBootstrapAuthFromCookie();
    if (to.meta.requiresAuth && !authStore.isAuthenticated) {
      next({ path: schoolCareBridgePath(), query: { redirect: to.fullPath }, replace: true }); return;
    }
    if (authStore.isAuthenticated && authStore.user?.requiresPasswordChange === true) {
      const school = String(to.params.organizationSlug || '');
      next({ path: school ? schoolCareBridgePath(school, '/change-password') : '/change-password', query: { redirect: to.fullPath }, replace: true });
      return;
    }
    // Each workspace checks server authorization before showing school information.
    next(); return;
  }
  if (isSchoolCareBridgePath(to.path) && to.meta.requiresAuth && !authStore.isAuthenticated) {
    await tryBootstrapAuthFromCookie();
    if (!authStore.isAuthenticated) { next({ path: schoolCareBridgePath(String(to.params.organizationSlug || '')), query: { redirect: to.fullPath }, replace: true }); return; }
  }

  if (isFamilyHost() && !to.meta?.familyCommandCenter && !to.meta?.familyWebsite) {
    next({ name: 'FamilyCommandCenter', query: to.query, hash: to.hash, replace: true });
    return;
  }
  // Family devices use their own server session, independent of workplace timeout.
  if (to.meta?.familyCommandCenter) { next(); return; }

  // Dedicated Quick View hosts only serve QV routes (PIN gate / token bind).
  if (isQuickViewHost() && !to.meta?.publicQuickView) {
    next({ name: 'QuickViewLauncher', replace: true });
    return;
  }

  // Navigation loop breaker: must run before any redirecting guard below.
  {
    const now = Date.now();
    _navBeforeEachHits = _navBeforeEachHits.filter((t) => now - t < NAV_LOOP_WINDOW_MS);
    _navBeforeEachHits.push(now);
    _navLoopRecentHops.push(`${String(from?.fullPath || from?.path || '')} → ${String(to?.fullPath || to?.path || '')}`);
    if (_navLoopRecentHops.length > 24) _navLoopRecentHops = _navLoopRecentHops.slice(-24);
    if (
      _navBeforeEachHits.length > NAV_LOOP_LIMIT &&
      now - _navLoopBrokenAt > NAV_LOOP_COOLDOWN_MS
    ) {
      _navLoopBrokenAt = now;
      _navBeforeEachHits = [];
      const hopTrace = _navLoopRecentHops.slice(-12).join(' | ');
      _navLoopRecentHops = [];

      // Fresh login / admin slug ping-pong: do NOT wipe the session.
      // Classic failure: /itsco/admin ↔ /admin on app.itsco.health after password login.
      const hasClientAuthHint = (() => {
        try {
          return !!(authStore.isAuthenticated || localStorage.getItem('authToken') || localStorage.getItem('user'));
        } catch {
          return !!authStore.isAuthenticated;
        }
      })();
      const looksLikeAdminSlugPingPong = /\/admin/.test(hopTrace) && (
        hopTrace.includes('/admin |') || hopTrace.includes('→ /admin')
      );
      if (hasClientAuthHint && (isFreshLoginWindow(now) || looksLikeAdminSlugPingPong)) {
        const recoveryPath = flattenPathForHostPortal(getDashboardRoute(), brandingStore);
        // eslint-disable-next-line no-console
        console.error(
          '[nav-loop-breaker] Redirect loop during post-login routing; keeping session and landing on role-appropriate home.',
          { recoveryPath, hopTrace }
        );
        if (String(to.path || '') !== recoveryPath) {
          next({ path: recoveryPath, replace: true });
        } else {
          next();
        }
        return;
      }

      // Stale session: drop client auth so requiresGuest login stops bouncing to dashboard.
      try { authStore.clearAuth?.(); } catch { /* best-effort */ }
      try {
        const sessionId = localStorage.getItem('sessionId');
        api.post('/auth/logout', { sessionId, reason: 'nav_loop_recovery' }, { skipAuthRedirect: true }).catch(() => {});
      } catch { /* ignore */ }
      // eslint-disable-next-line no-console
      console.error(
        '[nav-loop-breaker] Redirect loop detected; cleared the stale session and routed to login to recover.',
        hopTrace
      );
      const hostImplied = String(brandingStore.portalHostPortalUrl || getCurrentPortalSlugFromHostCache() || '').trim().toLowerCase() || null;
      const slug = getDefaultOrganizationSlug();
      const loginPath = slug
        ? buildOrgLoginPath(slug, null, hostImplied)
        : '/login';
      if (String(to.path || '') !== loginPath) {
        next({ path: loginPath, replace: true });
      } else {
        next();
      }
      return;
    }
  }

  // Native iOS/Android builds can be pinned to one tenant slug (SSTC by default).
  // This keeps app launches in the intended branded surface instead of generic /login.
  if (Capacitor.isNativePlatform() && NATIVE_APP_ORG_SLUG) {
    const rawPath = String(to.path || '');
    const isAlreadyScoped =
      rawPath === `/${NATIVE_APP_ORG_SLUG}` || rawPath.startsWith(`/${NATIVE_APP_ORG_SLUG}/`);
    const isSummitStatsAlias =
      rawPath === '/summit-stats' || rawPath.startsWith('/summit-stats/');

    // Hard block: if the path contains an org slug that is NOT the native SSTC slug,
    // redirect to the SSTC dashboard. This prevents native users from accidentally or
    // intentionally navigating to other organizations' portals.
    if (!isAlreadyScoped && !isSummitStatsAlias) {
      const orgSlugInPath = rawPath.match(/^\/([^/]+)\//)?.[1] || rawPath.match(/^\/([^/]+)$/)?.[1];
      if (orgSlugInPath && orgSlugInPath !== NATIVE_APP_ORG_SLUG && orgSlugInPath !== 'login') {
        const dest = rawPath.startsWith('/') ? `/${NATIVE_APP_ORG_SLUG}` + rawPath.slice(1 + orgSlugInPath.length) : `/${NATIVE_APP_ORG_SLUG}/my_club_dashboard`;
        next({ path: dest || `/${NATIVE_APP_ORG_SLUG}/my_club_dashboard`, query: to.query, hash: to.hash, replace: true });
        return;
      }
    }

    if (isSummitStatsAlias) {
      const rest = rawPath === '/summit-stats' ? '' : rawPath.slice('/summit-stats'.length);
      next({ path: `/${NATIVE_APP_ORG_SLUG}${rest}`, query: to.query, hash: to.hash, replace: true });
      return;
    }

    const shouldScopeToTenant =
      !isAlreadyScoped &&
      !to.meta.organizationSlug &&
      (rawPath === '/' ||
        rawPath === '/login' ||
        rawPath === '/dashboard' ||
        rawPath === '/mydashboard' ||
        rawPath === '/account-info' ||
        rawPath === '/preferences' ||
        rawPath === '/credentials' ||
        rawPath === '/home' ||
        rawPath === '/my_club_dashboard' ||
        rawPath.startsWith('/season/') ||
        rawPath === '/challenges' ||
        rawPath.startsWith('/challenges/') ||
        rawPath.startsWith('/admin') ||
        rawPath.startsWith('/on-demand-training') ||
        rawPath.startsWith('/my-learning') ||
        rawPath.startsWith('/club-store'));

    if (shouldScopeToTenant) {
      const scopedPath = (() => {
        if (rawPath === '/') return `/${NATIVE_APP_ORG_SLUG}/login`;
        if (rawPath === '/challenges') return `/${NATIVE_APP_ORG_SLUG}/my_club_dashboard`;
        if (rawPath.startsWith('/challenges/')) {
          const rest = rawPath.slice('/challenges/'.length);
          return rest ? `/${NATIVE_APP_ORG_SLUG}/season/${rest}` : `/${NATIVE_APP_ORG_SLUG}/my_club_dashboard`;
        }
        return `/${NATIVE_APP_ORG_SLUG}${rawPath}`;
      })();
      next({ path: scopedPath, query: to.query, hash: to.hash, replace: true });
      return;
    }
  }

  // Summit Stats canonical slug redirect: /summit-stats/* or /ssc/* → /sstc/*
  // Only redirect legacy aliases — never redirect /sstc/* to itself (infinite loop).
  {
    const rawPath = String(to.path || '');
    const legacyBases = ['/summit-stats', '/ssc'];
    const matchedLegacy = legacyBases.find((b) => rawPath === b || rawPath.startsWith(`${b}/`));
    if (matchedLegacy) {
      const rest = rawPath === matchedLegacy ? '' : rawPath.slice(matchedLegacy.length);
      next({ path: `/sstc${rest}`, query: to.query, hash: to.hash, replace: true });
      return;
    }
    // Handle /sstc/summit-stats/* or /sstc/ssc/* or /sstc/sstc/* → /sstc/*
    const sstcDoubled = ['/sstc/summit-stats', '/sstc/ssc', '/sstc/sstc'];
    const matchedDoubled = sstcDoubled.find((b) => rawPath === b || rawPath.startsWith(`${b}/`));
    if (matchedDoubled) {
      const rest = rawPath.slice(matchedDoubled.length) || '/';
      next({ path: `/sstc${rest}`, query: to.query, hash: to.hash, replace: true });
      return;
    }
  }

  // Custom domain / subdomain portals: never keep /{portalSlug}/… in the path (host is already the bucket).
  // Use resolveHostPortalSlug so app.itsco.health ≡ itsco even when /agencies/resolve returns null.
  // Resolve cookie/SSO identity before workspace, branding, and role guards run.
  const marketingEdit = to.meta.publicMarketingHub && (to.query.editWebsite === '1' || to.query.sso === '1');
  if (to.meta.requiresAuth || marketingEdit || ['ConversaEvent', 'CompanyEventStaff', 'ConversaLogin'].includes(to.name)) await tryBootstrapAuthFromCookie();
  // Cookie bootstrap can establish the actor. From here on, only this actor's
  // current navigation may apply a workspace result or issue a redirect.
  const organizationIsCurrent = captureOrganizationNavigation(authStore, navigation);
  if (!organizationIsCurrent()) return next(false);
  const namedSlug = to.meta.requiresAuth ? to.params.organizationSlug : '';
  agencyStore.setNavigationSlug(namedSlug);
  if (namedSlug && authStore.isAuthenticated && !['school_staff', 'club_manager'].includes(authStore.user?.role)) {
    const rows = agencyStore.userAgencies?.length ? agencyStore.userAgencies : authStore.user?.agencies;
    const target = namedMembership(rows, namedSlug);
    if (target && to.name === 'OrganizationSettings' && to.query.agencyId
        && String(to.query.agencyId) !== String(target.id) && authStore.user?.role !== 'super_admin') {
      return next({ name: to.name, params: to.params, query: { ...to.query, agencyId: String(target.id) }, hash: to.hash, replace: true });
    }
    if (target && isTenantOrganizationType(target) && !isBookClubAgency(target)
        && Number(target.id) !== Number(agencyStore.currentAgency?.id)) agencyStore.setCurrentAgency(target);
  }
  // Assistants have a separate, closed navigation surface. This runs before
  // tenant routing and avoids hydrating staff organizations or employee widgets.
  if (String(authStore.user?.role || '').toLowerCase() === 'assistant') {
    if (to.name === 'AssistantDashboard' || to.meta.accountSecurity === true || to.name === 'SessionEnded') { next(); return; }
    next({ path: '/assistant', replace: true }); return;
  }
  if (to.name === 'AssistantTeams') {
    if (!authStore.isAuthenticated) { next({ path: '/login', query: { redirect: to.fullPath }, replace: true }); return; }
    if (String(authStore.user?.role || '').toLowerCase() !== 'super_admin' || Number(authStore.user?.id) !== 501) { next({ path: getDashboardRoute(), replace: true }); return; }
    next(); return;
  }
  const hostPortalEarly = resolveHostPortalSlug(brandingStore);
  const workspaceHost = window.location.hostname;
  const platformHost = isPlatformWorkspaceHost(workspaceHost) || isLocalWorkspaceHost(workspaceHost);
  const routeWorkspaceSlug = String(to.params.organizationSlug || '').trim().toLowerCase();

  if (authStore.isAuthenticated && isSuperadminRole(authStore.user?.role) &&
      ['Settings', 'OrganizationSettings'].includes(String(to.name)) && Number(to.query.agencyId) > 0) {
    const selected = await agencyStore.hydrateAgencyById(Number(to.query.agencyId));
    if (!organizationIsCurrent()) return next(false);
    const selectedSlug = getAgencyPortalKey(selected);
    if (selectedSlug && selectedSlug !== (routeWorkspaceSlug || hostPortalEarly)) {
      await navigateWorkspace(tenantWorkspaceDestination({
        agency: selected, role: authStore.user.role, hostname: workspaceHost,
        hostPortalSlug: hostPortalEarly, path: '/admin/settings', query: to.query, hash: to.hash
      }), router, { agencyId: Number(selected.id), replace: true });
      next(false);
      return;
    }
  }

  // Canonicalize tenant entries before applying any tenant state or branding.
  // Child portals (schools/programs) remain under their existing parent navigation.
  if (authStore.isAuthenticated && to.meta.requiresAuth && !to.meta.fundthred && routeWorkspaceSlug &&
    !isFamilyPortalRoute({ role: authStore.user?.role, path: to.path }) && (
    (hostPortalEarly && routeWorkspaceSlug !== hostPortalEarly) ||
    (isPlatformWorkspaceHost(workspaceHost) && !isSuperadminRole(authStore.user?.role))
  )) {
    const target = findKnownAgencyByPortalKey(routeWorkspaceSlug, agencyStore, authStore)
      || await organizationStore.fetchBySlug(routeWorkspaceSlug);
    if (!organizationIsCurrent()) return next(false);
    if (target && isTenantOrganizationType(target)) {
      const prefix = `/${routeWorkspaceSlug}`;
      const path = to.path.startsWith(`${prefix}/`) ? to.path.slice(prefix.length) : '/admin';
      const destination = tenantWorkspaceDestination({
        agency: target, role: authStore.user?.role, hostname: workspaceHost,
        hostPortalSlug: hostPortalEarly, path, query: to.query, hash: to.hash
      });
      if (destination.hostname !== workspaceHost) {
        await navigateWorkspace(destination, router, { agencyId: Number(target.id), replace: true });
        next(false);
        return;
      }
    }
  }

  if (platformHost && !hostPortalEarly && authStore.isAuthenticated && to.meta.requiresAuth &&
      !to.meta.practiceTransitionWorkspace && !routeWorkspaceSlug && isSuperadminRole(authStore.user?.role)) {
    agencyStore.setPlatformMode();
    organizationStore.clearOrganization();
    brandingStore.setActiveRouteSlug('');
    brandingStore.clearPortalTheme();
  }
  if (hostPortalEarly) {
    // Keep branding store aligned so other checks (redundant slug, login paths) agree.
    if (!brandingStore.portalHostPortalUrl) {
      try { brandingStore.portalHostPortalUrl = hostPortalEarly; } catch { /* ignore */ }
    }
    const rawPath = String(to.path || '');
    const prefix = `/${hostPortalEarly}`;
    if (rawPath === prefix || rawPath.startsWith(`${prefix}/`)) {
      const rest = rawPath === prefix ? '/' : rawPath.slice(prefix.length) || '/';
      // Provider mobile shell is only registered under /:organizationSlug/provider-mobile; /provider-mobile redirects back to a slugbed URL.
      if (rest !== '/provider-mobile' && !rest.startsWith('/provider-mobile/')) {
        // Only replace when we are canonicalizing the *same* page (slugbed ↔ flat).
        // Using replace for every strip wiped the previous page (e.g. /admin) from history,
        // so Back from /tickets jumped to pre-login instead of the dashboard.
        const fromPath = String(from.path || '');
        const fromPrefixed = fromPath === prefix || fromPath.startsWith(`${prefix}/`);
        const fromRest = fromPrefixed
          ? (fromPath === prefix ? '/' : fromPath.slice(prefix.length) || '/')
          : null;
        const sameLogicalPage = fromRest === rest || fromPath === rest;
        next({ path: rest, query: to.query, hash: to.hash, replace: sameLogicalPage });
        return;
      }
    }
  }

  // Signing in on another tenant's host does not give this account access to
  // that tenant. Scope a flat authenticated route to an actual membership
  // before the host-branding fallback can select the host's live agency.
  if (hostPortalEarly && authStore.isAuthenticated && !isSuperadminRole(authStore.user?.role)
      && to.meta.requiresAuth && !to.meta.organizationSlug && !to.meta.fundthred && !to.meta.practiceTransitionWorkspace
      && !userHasSlugAccess(hostPortalEarly, agencyStore, authStore)) {
    const ownSlug = getDefaultOrganizationSlug();
    if (ownSlug && ownSlug !== hostPortalEarly) {
      next({ path: `/${ownSlug}${to.path}`, query: to.query, hash: to.hash, replace: true });
      return;
    }
  }

  // Dedicated tenant hosts own flat authenticated routes. If a superadmin previously
  // selected another tenant, flat pages like app.itsco.health/note-aid must not keep
  // sending X-Agency-Id for that old tenant or rendering its shell.
  if (
    hostPortalEarly &&
    authStore.isAuthenticated &&
    to.meta.requiresAuth &&
    !to.meta.organizationSlug &&
    !to.meta.practiceTransitionWorkspace
  ) {
    const currentKey = getAgencyPortalKey(agencyStore.currentAgency);
    if (currentKey !== hostPortalEarly) {
      try {
        let hostAgency = findKnownAgencyByPortalKey(hostPortalEarly, agencyStore, authStore);
        if (!hostAgency) {
          hostAgency = await organizationStore.fetchBySlug(hostPortalEarly);
          if (!organizationIsCurrent()) return next(false);
        }
        if (hostAgency && isTenantOrganizationType(hostAgency)) {
          agencyStore.setCurrentAgency(hostAgency);
          organizationStore.setCurrentOrganization(hostAgency);
          if (!brandingStore.portalAgency || String(brandingStore.portalAgency?.slug || '').trim().toLowerCase() !== hostPortalEarly) {
            await brandingStore.fetchAgencyTheme(hostPortalEarly);
            if (!organizationIsCurrent()) return next(false);
          }
        }
      } catch {
        // Best effort; route role/API guards still enforce access server-side.
      }
    }
  }

  const userStatus = authStore.user?.status;
  const isPending = userStatus === 'pending';
  const isReadyForReview = userStatus === 'ready_for_review';
  const mustChangePassword = authStore.user?.requiresPasswordChange === true;
  // Everyone may inspect their own sessions and set up a second factor, even
  // when a tenant waiver, onboarding step or password rotation is pending.
  if (to.meta.accountSecurity && authStore.isAuthenticated) { next(); return; }

  // Allow magic-link flows even if a stale "user" is stored locally.
  // These flows are token-based and should not be blocked by requiresGuest redirects.
  if (isTokenAuthenticationRoute(to) || [
    'PublicIntakeSigning', 'PublicIntakeSigningShort', 'CoGuardianInvite', 'OrganizationCoGuardianInvite'
  ].includes(to.name)) {
    next();
    return;
  }

  // Kiosk users: restrict to /kiosk/* routes only
  const isKioskUser = String(authStore.user?.role || '').toLowerCase() === 'kiosk';
  const isKioskRoute = String(to.path || '').startsWith('/kiosk');
  if (authStore.isAuthenticated && isKioskUser && !isKioskRoute) {
    next('/kiosk/app');
    return;
  }

  // Club managers (admin with only affiliation orgs): redirect /admin to /sstc/admin
  // Never re-prefix when the hostname already implies that slug — that creates
  // /itsco/admin ↔ /admin ping-pong on app.itsco.health after password login.
  const isAdminPath = to.path === '/admin' || String(to.path || '').startsWith('/admin/');
  if (authStore.isAuthenticated && isAdminPath && !to.meta.organizationSlug) {
    const userRole = String(authStore.user?.role || '').toLowerCase();
    if (userRole === 'admin') {
      let list = agencyStore.userAgencies?.value ?? agencyStore.userAgencies ?? [];
      if (!Array.isArray(list)) list = [];
      if (list.length === 0) await agencyStore.fetchUserAgencies();
      if (!organizationIsCurrent()) return next(false);
      const orgs = agencyStore.userAgencies?.value ?? agencyStore.userAgencies ?? [];
      const orgList = Array.isArray(orgs) ? orgs : [];
      if (orgList.length === 1) {
        const org = orgList[0];
        const orgType = String(org?.organization_type || org?.organizationType || '').toLowerCase();
        if (orgType === 'affiliation') {
          const slug = org?.parent_slug || org?.slug || org?.portal_url || org?.portalUrl;
          if (slug && String(slug).trim() && !isPortalHostSlugRedundantInPath(brandingStore, slug)) {
            const rest = to.path === '/admin' ? '' : to.path.slice(6);
            const qs = to.fullPath.includes('?') ? to.fullPath.slice(to.fullPath.indexOf('?')) : '';
            next(`/${slug}/admin${rest}${qs}`);
            return;
          }
        }
      }
    }
  }

  // Always keep activeRouteSlug in sync — this makes color computeds reactive to every navigation.
  // Clear on non-slug routes so platform pages don't inherit a stale org slug.
  if (!to.meta.organizationSlug) {
    brandingStore.setActiveRouteSlug('');
  }

  // Workspace URLs own the shell; settings selections must not override their branding.
  brandingStore.setSettingsTenantPickerBrandingActive(false);

  // Prevent stale org branding “flash” when leaving a branded portal.
  if (!to.meta.organizationSlug && from.meta.organizationSlug) {
    // On custom-domain portals, /login should remain branded (portalHostPortalUrl is set at boot).
    if (!brandingStore.portalHostPortalUrl) {
      brandingStore.clearPortalTheme();
    } else {
      // Soft-switch may have left portalAgency on a foreign tenant (e.g. NLU on ITSCO host).
      // Restore the host theme so flat /admin chrome matches ITSCO, not the prior visit.
      const hostPortal = String(brandingStore.portalHostPortalUrl || '').trim().toLowerCase();
      const portalSlug = String(brandingStore.portalAgency?.slug || '').trim().toLowerCase();
      if (hostPortal && portalSlug !== hostPortal) {
        try {
          await brandingStore.fetchAgencyTheme(hostPortal);
          if (!organizationIsCurrent()) return next(false);
        } catch {
          // best effort
        }
      }
    }
  }

  // Prevent stale org branding “flash” when going to platform login — but custom app hosts
  // (app.client.com) resolve portal from host; don't clear theme while cache/resolve still applies.
  if (to.path === '/login') {
    const hostCachedPortal = getCurrentPortalSlugFromHostCache();
    if (!brandingStore.portalHostPortalUrl && !hostCachedPortal) {
      brandingStore.clearPortalTheme();
    }
  }

  // Public marketing hub: apply hub theme (not org slug theme).
  if (to.meta.publicMarketingHub) {
    const hubSlug = String(to.params.hubSlug || '').trim();
    if (hubSlug) {
      try {
        await brandingStore.fetchPublicMarketingHubTheme(hubSlug);
        if (!organizationIsCurrent()) return next(false);
      } catch {
        // best effort
      }
    }
  }

  // Public agency-wide events (/open-events/:agencySlug) — same theme as /:slug/events (not organizationSlug-based).
  if (to.meta.publicAgencyEventsOpen || to.meta.publicAgencyEnrollOpen) {
    const s = String(to.params.agencySlug || '').trim();
    if (s) {
      try {
        await brandingStore.fetchAgencyTheme(s, { pageContext: 'public_events' });
        if (!organizationIsCurrent()) return next(false);
      } catch {
        // best effort
      }
    }
  }

  // On slug-prefixed routes, load org context + apply branding.
  // This is what keeps the portal branded consistently across all authenticated pages.
  if (!organizationIsCurrent()) return next(false);
  if (to.meta.organizationSlug) {
    const slug = to.params.organizationSlug;

    // Always update the reactive activeRouteSlug FIRST so color computeds re-fire immediately
    // for the new org — even before fetchAgencyTheme resolves.
    const previousBrandSlug = brandingStore.activeRouteSlug;
    brandingStore.setActiveRouteSlug(typeof slug === 'string' ? slug : '');
    if (typeof slug === 'string' && slug && authStore.isAuthenticated) {
      brandingStore.syncDocumentThemeFromSelectedAgency();
    }

    // Query-only updates (e.g. Skill Builders event portal hub cards set ?section=) must not re-run
    // theme + org hydration — that caused repeated global loading and "stuck" section switches.
    const queryOnlySameOrgRoute =
      from.path &&
      to.path === from.path &&
      String(to.name || '') === String(from.name || '') &&
      typeof slug === 'string' &&
      slug &&
      String(from.params.organizationSlug || '') === String(slug);

    // Reuse established tenant context between authenticated pages. Refetching
    // branding and the same organization here blocked every return to a client list.
    const currentOrg = organizationStore.currentOrganization;
    const matchesOrganization = orgMatchesSlug(currentOrg, slug);
    const sameAuthenticatedTenant = authStore.isAuthenticated && to.meta.requiresAuth && from.meta?.requiresAuth
      && typeof slug === 'string' && !!slug && from.params?.organizationSlug === slug && matchesOrganization;
    // A canceled switch may have applied branded chrome before its slug lookup finished.
    const differentBrand = [previousBrandSlug, brandingStore.portalAgency?.slug]
      .some(value => value && String(value).toLowerCase() !== String(slug).toLowerCase());
    const reuseOrganization = sameAuthenticatedTenant || (queryOnlySameOrgRoute && (!currentOrg || matchesOrganization));
    if (differentBrand || !reuseOrganization) {
      const isProviderPlus = String(authStore.user?.role || '').toLowerCase() === 'provider_plus';
      if (typeof slug === 'string' && slug && authStore.isAuthenticated && authStore.user && (isSupervisor(authStore.user) || isProviderPlus)) {
        await agencyStore.fetchSuperviseePortalSlugs();
        if (!organizationIsCurrent()) return next(false);
      }
      if (typeof slug === 'string' && slug) {
        // Apply portal branding for all slug routes (public + authenticated).
        // On a dedicated app host (e.g. app.itsco.health ≡ agency itsco), super_admins touring
        // /itsco/... paths should not re-fetch the same portal theme every navigation — it causes
        // visible header/logo flicker vs paths without the redundant slug prefix.
        try {
          const pageContext =
            to.meta.publicSkillBuildersEventsBranding ||
            to.meta.publicAgencyEventsBranding ||
            to.meta.publicAgencyEnrollBranding ||
            to.meta.publicSkillBuildersProgramEnrollBranding
              ? 'public_events'
              : undefined;
          const isSuperAdmin = String(authStore.user?.role || '').toLowerCase() === 'super_admin';
          const hostPortal = String(
            brandingStore.portalHostPortalUrl || getCurrentPortalSlugFromHostCache() || ''
          )
            .trim()
            .toLowerCase();
          const slugNorm = String(slug).trim().toLowerCase();
          const portalSlugNow = String(brandingStore.portalAgency?.slug || '').trim().toLowerCase();
          const skipRedundantTheme =
            authStore.isAuthenticated &&
            isSuperAdmin &&
            hostPortal &&
            slugNorm === hostPortal &&
            portalSlugNow === hostPortal;
          // Login routes fetch their own login-theme in onMounted (fetchLoginTheme), which applies
          // full branding via setPortalThemeFromLoginTheme. Skip the guard's /theme call to avoid
          // a redundant round-trip that causes a visible flash before the richer theme loads.
          const isLoginRoute = to.name === 'OrganizationLogin' || to.name === 'ParentOrganizationLogin';
          // Fetch theme and organization slug concurrently rather than sequentially.
          const [ , orgResult ] = await Promise.allSettled([
            (!skipRedundantTheme && !isLoginRoute)
              ? brandingStore.fetchAgencyTheme(slug, pageContext ? { pageContext } : {})
              : Promise.resolve(null),
            organizationStore.fetchBySlug(slug)
          ]);
          if (!organizationIsCurrent()) return next(false);

          // Keep organization store aligned to the slug for portal pages.
          // Nested orgs (school/program/learning/book club) must NOT become currentAgency —
          // keep the parent tenant for nav/theme/data scoping.
          const org = orgResult.status === 'fulfilled' ? orgResult.value : null;
          const roleLower = String(authStore.user?.role || '').toLowerCase();
          const isSuperAdminUser = roleLower === 'super_admin' || roleLower === 'superadmin';
          if (org && authStore.isAuthenticated && isSuperAdminUser) {
            // Superadmins touring authenticated tenant routes (Management → Admin Dashboard)
            // must scope currentAgency to that tenant; otherwise HQ shells/APIs stay platform-mode.
            if (to.meta.requiresAuth && isTenantOrganizationType(org)) {
              agencyStore.setCurrentAgency({ ...namedMembership(agencyStore.userAgencies, slug), ...org });
            }
          } else if (org && authStore.isAuthenticated && !isSuperAdminUser) {
            // IMPORTANT: Do NOT overwrite the user's current agency context just because they visited a public
            // organization splash page. Only sync currentAgency when:
            // - the route requires auth (they are entering a branded portal), OR
            // - the user actually belongs to that organization (prevents “/school” prefix sticking).
            const shouldSyncAgencyContext = !!to.meta.requiresAuth || userHasSlugAccess(slug, agencyStore, authStore);
            if (shouldSyncAgencyContext) {
              const memberships = [
                ...(Array.isArray(agencyStore.userAgencies) ? agencyStore.userAgencies : []),
                ...(Array.isArray(agencyStore.agencies) ? agencyStore.agencies : [])
              ];
              const isBookClub = isBookClubAgency(org);
              const isNested = isNestedOrganizationType(org);
              const orgType = String(org?.organization_type || org?.organizationType || '').toLowerCase();
              const isSstcAffiliation = isNested && (orgType === 'affiliation' || orgType === 'clubwebapp') && !isBookClub;

              // Book Club org rows have no dashboard — send members to the parent tenant dashboard.
              const pathNorm = String(to.path || '');
              if (isBookClub && /\/dashboard\/?$/i.test(pathNorm)) {
                const parent = getParentAgencyFromOrg(org, memberships);
                const parentSlug = getOrgSlug(parent) || String(org?.parent_slug || org?.parentSlug || '').trim();
                if (parent) agencyStore.setCurrentAgency(parent);
                if (parentSlug) {
                  next({ path: `/${parentSlug}/dashboard`, replace: true });
                  return;
                }
              }

              if (isBookClub || (isNested && !isSstcAffiliation)) {
                const parent = getParentAgencyFromOrg(org, memberships);
                if (parent && isTenantOrganizationType(parent)) {
                  agencyStore.setCurrentAgency(parent);
                } else if (isTenantOrganizationType(agencyStore.currentAgency)) {
                  // keep existing tenant
                } else {
                  const fallbackTenant = memberships.find((a) => isTenantOrganizationType(a));
                  if (fallbackTenant) agencyStore.setCurrentAgency(fallbackTenant);
                }
              } else if (userHasSlugAccess(slug, agencyStore, authStore) || namedMembership(authStore.user?.agencies, slug)) {
                // Full tenants + SSTC clubs (summit chrome) may own currentAgency.
                agencyStore.setCurrentAgency({ ...namedMembership(agencyStore.userAgencies, slug), ...org });
              }
            }
          }
        } catch (e) {
          // ignore
        }
      }
    }
  }

  // A company switch may change this person's role. Resolve the new scope
  // before evaluating route roles or capabilities.
  if (authStore.isAuthenticated && authStore.user?.agencyAccess &&
      Number(authStore.user.agencyAccess.agencyId) !== Number(agencyStore.currentAgency?.id) &&
      agencyStore.currentAgency?.id) await authStore.refreshUser();
  if (!organizationIsCurrent()) return next(false);

  // Tools & Aids is agency-only and must not run in school/program/learning portals.
  if (isToolsAidsRoute(to)) {
    let scopedOrgType = '';
    const scopedSlug = to.meta.organizationSlug && typeof to.params.organizationSlug === 'string'
      ? String(to.params.organizationSlug)
      : '';

    if (scopedSlug) {
      const currentOrg = organizationStore.currentOrganization;
      const currentOrgSlug = String(currentOrg?.slug || '');
      const org =
        currentOrg && currentOrgSlug === scopedSlug
          ? currentOrg
          : await organizationStore.fetchBySlug(scopedSlug);
      if (!organizationIsCurrent()) return next(false);
      scopedOrgType = String(org?.organization_type || org?.organizationType || '').toLowerCase();
    } else {
      const current = agencyStore.currentAgency?.value || agencyStore.currentAgency || null;
      scopedOrgType = String(current?.organization_type || current?.organizationType || '').toLowerCase();
    }

    if (isNonAgencyOrgType(scopedOrgType)) {
      if (scopedSlug) {
        next(`/${scopedSlug}/dashboard`);
      } else {
        next(getSlugAwarePath('/dashboard', to, authStore));
      }
      return;
    }
  }

  // Safety net: if currentAgency is set to a slug the user doesn't have access to,
  // fall back to their first stored agency (prevents getting "stuck" in a bad prefix).
  if (authStore.isAuthenticated && authStore.user?.role !== 'super_admin' && agencyStore.currentAgency) {
    const current = agencyStore.currentAgency?.value || agencyStore.currentAgency;
    const slug = current?.slug || current?.portal_url;
    if (slug && !userHasSlugAccess(slug, agencyStore, authStore)) {
      const fallback = getStoredUserAgencies()[0] || null;
      if (fallback) agencyStore.setCurrentAgency(fallback);
    }
  }

  // If user is authenticated and not super_admin, enforce slug-prefixed navigation
  // so branding stays consistent across all portal pages.
  const allowUnscopedDashboard =
    to.path === '/dashboard' ||
    to.path === '/mydashboard' ||
    String(to.name || '') === 'Dashboard';
  const allowUnscopedNotifications =
    to.path === '/notifications' ||
    to.path.startsWith('/notifications/') ||
    ['SupervisorNotifications', 'Notifications'].includes(String(to.name || ''));
  const allowUnscopedDocumentSigning = ['DocumentSigning', 'DocumentReview', 'DocumentPrint', 'SchoolCareBridgePartnerDocumentSigning'].includes(String(to.name || ''));
  // Users with affiliation (SSTC) access: redirect to club dashboard instead of platform /dashboard
  if (
    authStore.isAuthenticated &&
    authStore.user?.role !== 'super_admin' &&
    allowUnscopedDashboard &&
    to.path === '/dashboard'
  ) {
    const slug = getDefaultOrganizationSlug();
    if (slug && !isPortalHostSlugRedundantInPath(brandingStore, slug)) {
      const suffix = (to.fullPath || to.path).replace(/^\/dashboard/, '') || '';
      next(`/${slug}/dashboard${suffix}`);
      return;
    }
  }

  // Summit Stats (SSTC): members stay inside the club dashboard shell, not the shared provider dashboard.
  // Preserve only backoffice/provider-plus roles on /:slug/dashboard when they intentionally use the work surfaces.
  if (
    authStore.isAuthenticated &&
    to.name === 'OrganizationDashboard' &&
    typeof to.params.organizationSlug === 'string' &&
    isSstcTenantSlug(to.params.organizationSlug)
  ) {
    const roleNorm = String(authStore.user?.role || '').toLowerCase();
    if (!SSTC_ROLES_SKIP_MY_CLUB_DASH_REDIRECT.has(roleNorm)) {
      const slug = String(to.params.organizationSlug).trim();
      next({
        path: `/${slug}/my_club_dashboard`,
        query: to.query,
        hash: to.hash,
        replace: true
      });
      return;
    }
  }

  if (
    authStore.isAuthenticated &&
    typeof to.params.organizationSlug === 'string' &&
    isSstcTenantSlug(to.params.organizationSlug)
  ) {
    const roleNorm = String(authStore.user?.role || '').toLowerCase();
    const slug = String(to.params.organizationSlug).trim();
    const pathNorm = String(to.path || '');
    const summitPersonalAliases = new Set([
      `/${slug}/preferences`,
      `/${slug}/credentials`,
      `/${slug}/account-info`
    ]);
    if (!SSTC_ROLES_SKIP_MY_CLUB_DASH_REDIRECT.has(roleNorm) && summitPersonalAliases.has(pathNorm)) {
      next({
        path: `/${slug}/my_club_dashboard`,
        query: { ...to.query, view: 'account' },
        hash: to.hash,
        replace: true
      });
      return;
    }
  }

  if (
    authStore.isAuthenticated &&
    authStore.user?.role !== 'super_admin' &&
    to.meta.requiresAuth &&
    !to.meta.organizationSlug &&
    !allowUnscopedDashboard &&
    !allowUnscopedNotifications &&
    !allowUnscopedDocumentSigning &&
    !to.meta.practiceTransitionWorkspace &&
    to.name !== 'DependentPortal' &&
    !to.meta.fundthred
  ) {
    const slug = getDefaultOrganizationSlug();
    if (slug && !isPortalHostSlugRedundantInPath(brandingStore, slug)) {
      // Prefix the entire path (preserves queries/hash via fullPath).
      next(`/${slug}${to.fullPath}`);
      return;
    }
  }

  // School staff are locked to a single school-portal experience.
  // They should not access platform admin sections or other org routes.
  // Public/guest pages (parent intake, school referral, careers, etc.) stay
  // reachable so staff can check the same link a parent would — without a
  // redirect back into the portal.
  if (
    authStore.isAuthenticated &&
    String(authStore.user?.role || '').toLowerCase() === 'school_staff' &&
    !authStore.user?.__schoolOnboardingDemoUser &&
    !isSchoolOnboardingDemoActive() &&
    !isSchoolOnboardingDemoRoute(to) &&
    to.meta.requiresAuth
  ) {
    const allowedSlugs = getSchoolStaffPortalSlugs(agencyStore, authStore);
    const targetSlug = allowedSlugs[0] || getDefaultOrganizationSlug();
    const toSlug = typeof to.params.organizationSlug === 'string' ? String(to.params.organizationSlug) : null;
    const allowedRouteNames = new Set([
      'OrganizationDashboard',
      'OrganizationSchoolProviderProfile',
      'OrganizationChangePassword',
      'OrganizationSplash',
      'OrganizationDocumentSigning',
      'OrganizationDocumentReview',
      'OrganizationDocumentPrint',
      'OrganizationSchoolReinitPublic'
    ]);
    const allowedUnscopedRouteNames = new Set([
      'DocumentSigning',
      'SchoolCareBridgePartnerDocumentSigning',
      'DocumentReview',
      'SchoolReinitPublic',
      'SchoolVisitChange',
      'SchoolVisitManage',
      'SchoolOnboarding',
      'SchoolOnboardingDemo',
      'SchoolOnboardingStandaloneDemo',
      'SchoolOnboardingStart'
    ]);

    const allowed =
      (
        allowedRouteNames.has(String(to.name || '')) &&
        !!to.meta.organizationSlug &&
        (!toSlug || allowedSlugs.includes(String(toSlug)))
      ) ||
      allowedUnscopedRouteNames.has(String(to.name || ''));

    if (!allowed) {
      if (targetSlug) {
        next(`/${targetSlug}/dashboard`);
      } else {
        next('/login');
      }
      return;
    }
  }

  if (
    authStore.isAuthenticated &&
    String(authStore.user?.role || '').toLowerCase() === 'school_staff' &&
    !authStore.user?.__schoolOnboardingDemoUser &&
    !isSchoolOnboardingDemoActive() &&
    !isSchoolOnboardingDemoRoute(to)
  ) {
    const exemptRouteNames = new Set([
      'DocumentSigning',
      'SchoolCareBridgePartnerDocumentSigning',
      'DocumentReview',
      'OrganizationDocumentSigning',
      'OrganizationDocumentReview',
      'SchoolOnboarding',
      'SchoolOnboardingDemo',
      'SchoolOnboardingStandaloneDemo',
      'SchoolOnboardingStart'
    ]);
    const currentRouteName = String(to.name || '');
    // If a password change is required (e.g. temp-password login), let the
    // mustChangePassword guard below handle routing before checking the waiver.
    if (!exemptRouteNames.has(currentRouteName) && !mustChangePassword) {
      const slug = (typeof to.params.organizationSlug === 'string' && to.params.organizationSlug) || getDefaultOrganizationSlug();
      if (slug) {
        try {
          await getSchoolStaffWaiverStatus({
            api,
            authUser: authStore.user,
            organizationSlug: slug
          });
          // Waiver status is now cached for SchoolPortalView to pick up; the
          // portal itself shows a nudge prompt instead of hard-blocking navigation.
        } catch {
          // Best-effort: if status lookup fails, do not block navigation.
        }
      }
    }
  }
  
  // Handle root path redirect based on user role
  if (to.path === '/' && authStore.isAuthenticated) {
    next(getDashboardRoute());
    return;
  }

  // In installed mobile PWA mode, provider-access users should stay in the provider-mobile shell.
  if (
    authStore.isAuthenticated &&
    !isSchoolCareBridgePath(to.path) &&
    hasProviderMobileAccess(authStore.user) &&
    !to.meta.practiceTransitionWorkspace &&
    isStandalonePwa() &&
    isLikelyMobileViewport() &&
    to.meta.requiresAuth
  ) {
    const path = String(to.path || '');
    const isProviderMobileRoute = path.includes('/provider-mobile');
    // Tools & Aids hub (My Dashboard → AI Tools) must stay reachable; Note Workspace was already allowlisted.
    const isAllowedExternalRoute =
      path.includes('/note-aid') ||
      path.includes('/therapy-notes-generator') ||
      path.includes('/admin/note-aid') ||
      path.includes('/tools-aids') ||
      path.includes('/admin/tools-aids');
    if (!isProviderMobileRoute && !isAllowedExternalRoute) {
      const slug =
        (to.meta.organizationSlug && typeof to.params.organizationSlug === 'string' && to.params.organizationSlug) ||
        getDefaultOrganizationSlug();
      if (slug) {
        next(`/${slug}/provider-mobile/schedule`);
      } else {
        next('/provider-mobile');
      }
      return;
    }
  }
  
  // Block pending users from accessing training modules and certain routes
  if (to.meta.blockPendingUsers && isPending) {
    next(getSlugAwarePath('/dashboard', to, authStore));
    return;
  }
  
  // Block ready_for_review users from accessing most routes (access is locked)
  if (isReadyForReview && to.path !== '/pending-completion' && to.path !== '/dashboard') {
    next(getSlugAwarePath('/pending-completion', to, authStore));
    return;
  }

  // Enforce password rotation: if password is expired, force user into Change Password screen.
  if (authStore.isAuthenticated && mustChangePassword) {
    const isChangePassword =
      to.name === 'ChangePassword' ||
      to.name === 'OrganizationChangePassword' ||
      String(to.path || '').includes('/change-password');
    const isLogout = String(to.path || '').includes('/logout');
    if (!isChangePassword && !isLogout) {
      next(getSlugAwarePath('/change-password', to, authStore));
      return;
    }
  }

  const currentUserRoleNorm = String(authStore.user?.role || '').toLowerCase();
  const currentOrgSlug = typeof to.params?.organizationSlug === 'string' ? to.params.organizationSlug : '';

  // Compute the context-aware effective role for the current agency selection.
  // - Affiliation (club) context: map club_role (manager/assistant_manager → club_manager; member → global role).
  // - Work context: club_manager global role falls back to 'provider' so they can reach work routes.
  // - No agency context or anything else: use the global role unchanged.
  const _currentAgencyOrgType = String(agencyStore.currentAgency?.organization_type || '').toLowerCase();
  const _isAffiliationContext = _currentAgencyOrgType === 'affiliation';
  const _clubRole = String(agencyStore.currentAgency?.club_role || '').toLowerCase();
  const currentEffectiveRoleNorm = (() => {
    if (_isAffiliationContext) {
      // Club managers in club context act as club_manager regardless of their global work role.
      if (_clubRole === 'manager' || _clubRole === 'assistant_manager') return 'club_manager';
      // Club members fall back to their global role for general route access.
      return currentUserRoleNorm;
    }
    const agency = agencyStore.currentAgency;
    if (currentUserRoleNorm !== 'super_admin' && ownsIndependentBusiness(authStore.user, agency?.id, [agency])) return 'admin';
    // In a work-tenant context a global club_manager/assistant_manager should navigate as a provider.
    if (currentUserRoleNorm === 'club_manager' || currentUserRoleNorm === 'assistant_manager') return 'provider';
    return currentUserRoleNorm;
  })();

  if (
    authStore.isAuthenticated &&
    to.meta.requiresAuth &&
    routeRequiresSkillBuildersSchoolProgramFeature(to) &&
    !to.meta.requiresRole
  ) {
    const agency = agencyStore.currentAgency?.value ?? agencyStore.currentAgency ?? {};
    const pb = brandingStore.platformBranding || {};
    const sbAllowed = canAccessSkillBuildersSchoolProgramSurfaces({
      userRole: authStore.user?.role,
      agencyFeatureFlags: agency.feature_flags ?? agency.featureFlags,
      platformAvailableAgencyFeaturesJson: pb.available_agency_features_json ?? pb.availableAgencyFeaturesJson,
      tenantAvailableAgencyFeaturesOverrideJson:
        agency.tenant_available_agency_features_json ?? agency.tenantAvailableAgencyFeaturesJson
    });
    if (!sbAllowed && !hasSkillBuildersToolingBypass(authStore.user)) {
      next(getSlugAwarePath('/dashboard', to, authStore));
      return;
    }
  }

  if (
    authStore.isAuthenticated &&
    (currentUserRoleNorm === 'club_manager' || (_isAffiliationContext && (_clubRole === 'manager' || _clubRole === 'assistant_manager'))) &&
    currentOrgSlug &&
    isSscPortalSlug(String(currentOrgSlug).toLowerCase())
  ) {
    const p = String(to.path || '');
    const onSscAdmin = p === `/${currentOrgSlug}/admin` || p === `/${currentOrgSlug}/admin/`;
    if (userChoseWorkOverSummitFromStores(authStore, agencyStore, organizationStore)) {
      if (onSscAdmin) {
        next({ path: getDashboardRoute(), query: to.query, hash: to.hash, replace: true });
        return;
      }
    } else if (onSscAdmin) {
      next({ path: `/${currentOrgSlug}/club_manager_dashboard`, query: to.query, hash: to.hash, replace: true });
      return;
    }
  }
  if (
    authStore.isAuthenticated &&
    to.meta.requiresAuth &&
    currentUserRoleNorm !== 'super_admin' &&
    isSscPortalSlug(currentOrgSlug) &&
    !isAllowedSscAuthenticatedPath(to.path)
  ) {
    if (userChoseWorkOverSummitFromStores(authStore, agencyStore, organizationStore)) {
      next(getDashboardRoute());
      return;
    }
    next(`/${currentOrgSlug}/my_club_dashboard`);
    return;
  }
  
  if (to.meta.requiresAuth && !authStore.isAuthenticated) {
    const hydrated = await tryBootstrapAuthFromCookie();
    if (hydrated) {
      next();
      return;
    }
    const redirectPath = to.fullPath || to.path;
    if (isFundthredWorkspacePath(to.path)) {
      next({ ...fundthredLoginLocation(redirectPath), replace: true }); return;
    }
    const redirectQuery = redirectPath && redirectPath !== '/' ? `?redirect=${encodeURIComponent(redirectPath)}` : '';
    // If this is an organization-slug route, always keep the slug in the login redirect
    // so users land on "/:organizationSlug/login" (branded) instead of platform "/login".
    const slug =
      (to.meta.organizationSlug && typeof to.params.organizationSlug === 'string' && to.params.organizationSlug) ||
      null;
    if (slug) {
      const parent =
        to.meta.parentOrgSlug && typeof to.params.parentOrgSlug === 'string'
          ? to.params.parentOrgSlug
          : null;
      const hostImplied =
        String(
          brandingStore.portalHostPortalUrl || getCurrentPortalSlugFromHostCache() || ''
        )
          .trim()
          .toLowerCase() || null;
      const loginPath = buildOrgLoginPath(slug, parent, hostImplied);
      next({ path: loginPath, query: redirectPath && redirectPath !== '/' ? { redirect: redirectPath } : {}, replace: true });
      return;
    }
    // Otherwise, redirect based on stored agencies/user role.
    const loginUrl = getLoginUrl(authStore.user);
    const loginPathOnly = String(loginUrl || '/login').split('?')[0] || '/login';
    next({
      path: loginPathOnly,
      query: redirectPath && redirectPath !== '/' ? { redirect: redirectPath } : {},
      replace: true
    });
  } else if (to.meta.requiresAuth && serviceWorkspace(authStore.user,agencyStore.currentAgency).learningOnly && isClinicalWorkspacePath(to.path)) {
    next({path:to.params.organizationSlug?`/${to.params.organizationSlug}/students`:'/students',replace:true});
  } else if (to.meta.requiresBillingWorkspace && !canAccessBillingWorkspace(authStore.user)) {
    next({ path: getDashboardRoute(), replace: true });
  } else if (to.meta.requiresProviderMobileAccess) {
    if (hasProviderMobileAccess(authStore.user)) {
      next();
    } else {
      next({ path: getDashboardRoute(), replace: true });
    }
  } else if (to.meta.requiresGuest && authStore.isAuthenticated && !isTokenAuthenticationRoute(to)) {
    if (to.name === 'ConversaLogin' && /^\/conversa\/events\/[a-z0-9-]+\/[a-z0-9-]+(?:[?#]|$)/.test(String(to.query.redirect || '')) && !String(to.query.redirect).includes('\\')) {
      next({path:to.query.redirect,replace:true});return;
    }
    const auricwell = auricWellAccountDestination({
      hostname:window.location.hostname,role:authStore.user?.role,organizations:agencyStore.userAgencies?.length?agencyStore.userAgencies:authStore.user?.agencies,
      requestedSlug:to.params.organizationSlug || to.query.ssoOrg,redirectPath:to.query.redirect,auricwellEntry:to.query.workspace==='auricwell'
    });
    if (auricwell) {
      if (auricwell.organization) agencyStore.setCurrentAgency(auricwell.organization);
      if (auricwell.hardNavigate) { window.location.assign(auricwell.path); next(false); }
      else next({path:auricwell.path,replace:true});
      return;
    }
    const internalReturn = safeLoginDestination(to.query.redirect);
    if (internalReturn && !auricwellLoginDestination(internalReturn) && !authStore.user?.requiresPasswordChange) { next({path: internalReturn, replace:true}); return; }
    const returnTo = auricwellLoginDestination(to.query.redirect);
    if (returnTo) { window.location.assign(returnTo); next(false); return; }
    if (isFundthredLogin(to)) { next({ path: fundthredLoginLocation(to.query.redirect).query.redirect, replace: true }); return; }
    if (isPlotlineHost(window.location.hostname) && to.name === 'Login') { next({ path: '/plotline/app', replace: true }); return; }
    if (window.location.hostname === 'auricwell.com' && to.name === 'Login') { window.location.assign('/app'); next(false); return; }
    // Redirect to appropriate dashboard based on user role
    next({ path: getDashboardRoute(), replace: true });
  } else if (to.meta.requiresApprovedEmployee) {
    // Approved employees and ACTIVE_EMPLOYEE/TERMINATED_PENDING users can access on-demand training
    const canAccessOnDemand = authStore.user?.type === 'approved_employee' || 
                              authStore.user?.status === 'ACTIVE_EMPLOYEE' || 
                              authStore.user?.status === 'TERMINATED_PENDING' ||
                              authStore.user?.status === 'active' ||
                              authStore.user?.status === 'completed';
    if (canAccessOnDemand) {
      // Optional: capability gate (e.g., canViewTraining)
      const required = to.meta.requiresCapability
        ? (Array.isArray(to.meta.requiresCapability) ? to.meta.requiresCapability : [to.meta.requiresCapability])
        : [];
      const caps = authStore.user?.capabilities;
      // Backward-compat: if capabilities are not present yet, don't block navigation.
      const capsMissing = !caps || typeof caps !== 'object' || Object.keys(caps).length === 0;
      const hasAll = capsMissing ? true : (required.length === 0 ? true : required.every((k) => !!caps?.[k]));
      if (hasAll) next();
      else next(getDashboardRoute());
    } else {
      // Redirect to appropriate dashboard
      next(getDashboardRoute());
    }
  } else if (authStore.isAuthenticated && String(authStore.user?.role || '').toLowerCase() !== 'super_admin' && scopedSchoolCareBridgeDestination(to, agencyStore.userAgencies?.length ? agencyStore.userAgencies : (authStore.user?.agencies || []), workingOrganizationForNavigation(to, authStore, agencyStore))) {
    next(scopedSchoolCareBridgeDestination(to, agencyStore.userAgencies?.length ? agencyStore.userAgencies : (authStore.user?.agencies || []), workingOrganizationForNavigation(to, authStore, agencyStore)));
  } else if (authStore.isAuthenticated && providerSchoolPortalDestination({role:authStore.user?.role,path:to.path,dashboardPath:getDashboardRoute()})) {
    next(providerSchoolPortalDestination({role:authStore.user?.role,path:to.path,dashboardPath:getDashboardRoute()}));
  } else if (to.meta.requiresTicketDesk) {
    const agency = agencyStore.currentAgency?.value ?? agencyStore.currentAgency;
    const scopedAgencyId = String(to.params?.organizationSlug || '').trim()
      ? agency?.id : (Number(to.query?.agencyId) || agency?.id || null);
    if (canAccessTicketDesk(authStore.user, scopedAgencyId, currentEffectiveRoleNorm)) next();
    else next(getDashboardRoute());
  } else if (to.meta.requiresRole) {
    if (authStore.isAuthenticated && routeRequiresSchoolPortalsFeature(to)) {
      const agency = agencyStore.currentAgency?.value ?? agencyStore.currentAgency ?? {};
      const pb = brandingStore.platformBranding || {};
      const allowed = canAccessSchoolPortalsSurfaces({
        userRole: authStore.user?.role,
        agencyFeatureFlags: agency.feature_flags ?? agency.featureFlags,
        platformAvailableAgencyFeaturesJson: pb.available_agency_features_json ?? pb.availableAgencyFeaturesJson,
        tenantAvailableAgencyFeaturesOverrideJson:
          agency.tenant_available_agency_features_json ?? agency.tenantAvailableAgencyFeaturesJson
      });
      if (!allowed) {
        next(getSlugAwarePath('/dashboard', to, authStore));
        return;
      }
    }
    if (authStore.isAuthenticated && routeRequiresProgramOverviewDashboard(to)) {
      const agency = agencyStore.currentAgency?.value ?? agencyStore.currentAgency ?? {};
      const pb = brandingStore.platformBranding || {};
      const opts = {
        userRole: authStore.user?.role,
        agencyFeatureFlags: agency.feature_flags ?? agency.featureFlags,
        platformAvailableAgencyFeaturesJson: pb.available_agency_features_json ?? pb.availableAgencyFeaturesJson,
        tenantAvailableAgencyFeaturesOverrideJson:
          agency.tenant_available_agency_features_json ?? agency.tenantAvailableAgencyFeaturesJson
      };
      const allowed =
        canAccessSchoolPortalsSurfaces(opts) || canAccessSkillBuildersSchoolProgramSurfaces(opts);
      if (!allowed) {
        next(getSlugAwarePath('/dashboard', to, authStore));
        return;
      }
    }
    if (authStore.isAuthenticated && routeRequiresSkillBuildersSchoolProgramFeature(to)) {
      const agencySb = agencyStore.currentAgency?.value ?? agencyStore.currentAgency ?? {};
      const pbSb = brandingStore.platformBranding || {};
      const sbAllowed = canAccessSkillBuildersSchoolProgramSurfaces({
        userRole: authStore.user?.role,
        agencyFeatureFlags: agencySb.feature_flags ?? agencySb.featureFlags,
        platformAvailableAgencyFeaturesJson: pbSb.available_agency_features_json ?? pbSb.availableAgencyFeaturesJson,
        tenantAvailableAgencyFeaturesOverrideJson:
          agencySb.tenant_available_agency_features_json ?? agencySb.tenantAvailableAgencyFeaturesJson
      });
      // Event portal: assigned providers reach it from the program dashboard / top nav.
      // Per-event access is enforced by the API; do not bounce back to /dashboard (same program portal).
      const isEventPortalRoute = to.name === 'SkillBuildersEventPortal';
      if (!sbAllowed && !hasSkillBuildersToolingBypass(authStore.user) && !isEventPortalRoute) {
        next(getSlugAwarePath('/dashboard', to, authStore));
        return;
      }
    }
    const userRole = authStore.user?.role;
    // Use context-aware effectiveRole for navigation decisions (computed above from currentAgency).
    // Falls back to the global role for users with no active agency context.
    const userRoleNorm = currentEffectiveRoleNorm;
    const requiredRole = to.meta.requiresRole;
    const orgSlugForRoute = typeof to.params?.organizationSlug === 'string' ? to.params.organizationSlug : '';
    const clubManagerSscBypass =
      (currentUserRoleNorm === 'club_manager' || currentUserRoleNorm === 'assistant_manager') &&
      orgSlugForRoute &&
      isSscPortalSlug(String(orgSlugForRoute).toLowerCase()) &&
      (() => {
        const pathNorm = String(to.path || '');
        const prefix = `/${orgSlugForRoute}`;
        return (
          pathNorm.startsWith(`${prefix}/club_manager_dashboard`) ||
          pathNorm.startsWith(`${prefix}/my_club_dashboard`) ||
          pathNorm.startsWith(`${prefix}/admin`) ||
          pathNorm.startsWith(`${prefix}/operations-dashboard`)
        );
      })();

    // Club managers (any context, including SSTC work-tenant where effectiveRole = 'provider'): block payroll/audit surfaces.
    if (userRoleNorm === 'club_manager' || currentUserRoleNorm === 'club_manager') {
      const p = String(to.path || '');
      if (p.includes('/admin/audit-center') || p.includes('/admin/payroll') || p.includes('/admin/expenses')) {
        next(getDashboardRoute());
        return;
      }
    }

    // Support uses the agency-scoped metadata review supplied by Audit Center.
    
    // School staff should not use the employee "Office Schedule" or "Payroll" surfaces.
    // They should stay within their school portal dashboard.
    if (userRoleNorm === 'school_staff') {
      const blockedForSchoolStaff = ['/schedule', '/workforce-operations', '/school-operations', '/people-operations', '/admin/payroll', '/payroll', '/dashboard'];
      if (blockedForSchoolStaff.some((p) => to.path === p || to.path.startsWith(`${p}/`))) {
        next(getDashboardRoute());
        return;
      }
    }

    // Block CPAs and supervisors from accessing restricted routes
    const restrictedRoutes = ['/admin/modules', '/admin/documents', '/admin/settings', '/admin/checklist-items'];
    if ((userRole === 'clinical_practice_assistant' || userRole === 'provider_plus' || userRole === 'supervisor') && 
        restrictedRoutes.some(route => to.path.includes(route))) {
      next('/admin'); // Redirect (route redirects to slug)
      return;
    }
    
    const isSuperadminGuardianPreview =
      userRoleNorm === 'super_admin' &&
      String(to.query?.previewMode || '').trim().toLowerCase() === 'superadmin' &&
      (
        String(to.path || '') === '/guardian' ||
        String(to.path || '').endsWith('/guardian') ||
        String(to.path || '').includes('/guardian/')
      );

    const hasRequiredRole = hasRequiredRouteRole(userRoleNorm, requiredRole, {
      guardianPreview: isSuperadminGuardianPreview
    });

    const hasSubCoordinatorRoleBypass = to.meta.allowSubCoordinator === true && hasSubCoordinatorAccess(authStore.user);

    const ownerAgency = agencyStore.currentAgency?.value ?? agencyStore.currentAgency;
    const hasPracticeOwnerAccess = to.meta.allowIndependentPracticeOwner === true
      && Number(ownerAgency?.account_owner_user_id) === Number(authStore.user?.id)
      && ['life_coach', 'consultant'].includes(ownerAgency?.organization_type)
      && ownerAgency?.slug === orgSlugForRoute;
    if (clubManagerSscBypass || hasRequiredRole || hasSubCoordinatorRoleBypass || hasPracticeOwnerAccess) {
      // Optional: capability gate (e.g., canViewTraining / canSignDocuments)
      const required = to.meta.requiresCapability
        ? (Array.isArray(to.meta.requiresCapability) ? to.meta.requiresCapability : [to.meta.requiresCapability])
        : [];
      const caps = authStore.user?.capabilities;
      // Super admins should not be blocked by capability flags.
      if (userRoleNorm === 'super_admin') {
        next();
        return;
      }
      // Backward-compat: if capabilities are not present yet, don't block navigation.
      const capsMissing = !caps || typeof caps !== 'object' || Object.keys(caps).length === 0;
      const hasAll = capsMissing ? true : (required.length === 0 ? true : required.every((k) => !!caps?.[k]));
      if (hasAll) next();
      else if (clubManagerSscBypass) next();
      else next(getDashboardRoute());
    } else {
      // Redirect to appropriate dashboard
      next(getDashboardRoute());
    }
  } else if (to.meta.requiresCapability) {
    // Capability-only routes (no requiresRole). Must run after requiresRole so routes with BOTH
    // enforce role first — otherwise canViewTraining alone could reach /admin/modules while POSTs 403.
    const required = Array.isArray(to.meta.requiresCapability) ? to.meta.requiresCapability : [to.meta.requiresCapability];
    const caps = authStore.user?.capabilities;
    // Super admins should not be blocked by capability flags.
    if (currentEffectiveRoleNorm === 'super_admin') {
      next();
      return;
    }
    // Backward-compat: if capabilities are not present yet, don't block navigation.
    const capsMissing = !caps || typeof caps !== 'object' || Object.keys(caps).length === 0;
    const hasAll = capsMissing ? true : required.every((k) => !!caps?.[k]);
    if (hasAll) {
      next();
    } else {
      next(getDashboardRoute());
    }
  } else if (to.meta.blockApprovedEmployees) {
    // Guardians landing on employee-only surfaces get sent back to their portal
    if (String(authStore.user?.role || '').toLowerCase() === 'client_guardian') {
      next(getDashboardRoute());
      return;
    }
    // Block approved employees from accessing regular user routes
    if (authStore.user?.type === 'approved_employee') {
      next('/my-learning');
    } else {
      next();
    }
  } else {
    // Block archived / inactive users from all routes
    if (authStore.user?.status === 'ARCHIVED' || authStore.user?.status === 'INACTIVE_EMPLOYEE') {
      next('/login');
      return;
    }

    // Guardians should not roam general employee surfaces
    if (String(authStore.user?.role || '').toLowerCase() === 'client_guardian') {
      if (!isGuardianWorkspaceRoute(to)) {
        next(getDashboardRoute());
        return;
      }
    }

    // Approved employees: My Learning + on-demand module player only
    const isLearningRoute =
      to.path.includes('/on-demand-training')
      || to.path.includes('/my-learning')
      || to.name === 'MyLearning'
      || to.name === 'OrganizationMyLearning';
    if (authStore.user?.type === 'approved_employee' && !isLearningRoute) {
      next('/my-learning');
    } else {
      next();
    }
  }
});

router.afterEach((to, from, failure) => {
  if (failure) return;
  if (to.name === 'EmploymentNotice') return;
  updateItscoDocumentMeta(document, window.location.hostname, to.fullPath);
  const authStore = useAuthStore();
  if (!authStore.isAuthenticated) return;
  const path = String(to?.path || '');
  const query = to?.query || {};
  const queryKeys = Object.keys(query).filter((k) => query[k] != null && query[k] !== '');
  const queryString = queryKeys.length
    ? `?${new URLSearchParams(queryKeys.sort().map((k) => [k, String(query[k])])).toString()}`
    : '';
  const fullPath = `${path}${queryString}`;
  const workspacePage = /\/(dashboard|my-schedule|my-meetings|messages|tasks|note-aid|therapy-notes-generator|my-learning|tools-aids|notifications)$/.exec(path)?.[1];
  const page = workspacePage === 'dashboard' ? `dashboard/${query.tab || 'overview'}` : workspacePage || extractAdminPageFromPath(path);

  let clockedIn = false;
  let clockedInSessionId = null;
  try {
    const it = useIndirectTimeSessionStore();
    clockedIn = !!it.isClockedIn;
    clockedInSessionId = it.session?.id || null;
  } catch {
    /* store may not be ready */
  }
  if (clockedIn) {
    api.post('/auth/activity-log', {
      actionType: 'clocked_in_page_view',
      metadata: { path: fullPath, page, clockedInSessionId, tab: query.tab || null }
    }, { skipGlobalLoading: true }).catch(() => {});
  }

  const trackable =
    !!workspacePage
    || path.includes('/admin')
    || path.includes('/club_manager_dashboard')
    || /\/client-exchange(\/|$)/i.test(path)
    || path.includes('/schedule/')
    || /\/buildings(\/|$)/i.test(path);
  if (!trackable) return;

  api.post('/auth/activity-log', {
    actionType: 'admin_page_view',
    metadata: { path: workspacePage ? `${path}${query.tab ? `?tab=${encodeURIComponent(String(query.tab))}` : ''}` : fullPath, page, ...(clockedIn ? { clockedIn: true, clockedInSessionId } : {}) }
  }, { skipGlobalLoading: true }).catch(() => {});
});

export default router;
