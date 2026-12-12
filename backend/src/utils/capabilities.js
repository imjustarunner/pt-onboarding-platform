import { context as recordsContext } from '../services/recordsRequests/service.js';
import { hasClinicalSupervisionHistory } from '../services/clinicalSupervisionHistory.service.js';
import { checkAccess } from './accessControl.js';
import {financeAgencyIds} from '../services/finance/policy.js';
import User from '../models/User.model.js';
import { managedBillingAgencies } from '../services/managedBillingAccess.service.js';
import { listAgencyIdsInTenantTree, resolveTenantRootAgencyId } from './meDashboardTenantScope.js';
import { isAssistantIdentity, minimalAssistantCapabilities } from './assistantBoundaryPolicy.js';
import { loadAssistantIdentity } from '../services/assistantIdentity.service.js';
import { isQaAuditorIdentity, qaAuditorCapabilities } from './qaAuditorPolicy.js';
import { loadQaAuditorIdentity } from '../services/qaAuditorIdentity.service.js';

/**
 * Expand credentialed agency IDs to the full tenant tree (parent + affiliated orgs)
 * so credentialing access granted on any membership applies across affiliated tenants.
 */
export async function expandCredentialingAgencyIds(agencyIds) {
  const seed = [...new Set((agencyIds || []).map((id) => Number(id)).filter((n) => n > 0))];
  if (!seed.length) return [];
  const expanded = new Set(seed);
  await Promise.all(
    seed.map(async (id) => {
      try {
        const root = await resolveTenantRootAgencyId(id);
        const tree = await listAgencyIdsInTenantTree(root || id);
        for (const tid of tree || []) {
          const n = Number(tid);
          if (n > 0) expanded.add(n);
        }
      } catch {
        // best-effort; keep the seed id
      }
    })
  );
  return [...expanded];
}

/**
 * Agency-scoped access caps used by login and GET /users/me.
 * Keeps payroll / budget / credentialing flags consistent across auth surfaces.
 */
export async function buildAgencyAccessCaps(user, { effectiveRole } = {}) {
  const assistant = isAssistantIdentity(user) || (user?.id && await loadAssistantIdentity(user.id));
  if (assistant) return {
    payrollAgencyIds: [], departmentAgencyIds: [], credentialingAgencyIds: [], billingAgencyIds: [],
    billingManagementAgencyIds: [], managedBillingAgencyIds: [],
    capabilities: minimalAssistantCapabilities()
  };
  const qaAuditor = isQaAuditorIdentity(user) || (user?.id && await loadQaAuditorIdentity(user.id));
  if (qaAuditor) return {
    payrollAgencyIds: [], departmentAgencyIds: [], credentialingAgencyIds: [], billingAgencyIds: [],
    billingManagementAgencyIds: [], managedBillingAgencyIds: [],
    capabilities: qaAuditorCapabilities(qaAuditor?.account?.scopes || user?.qaAuditor?.scopes)
  };
  const roleForCaps = effectiveRole ?? user?.role ?? null;
  const userForCaps = user ? { ...user, role: roleForCaps } : null;
  const [payrollAgencyIds, departmentAgencyIds, rawCredentialingAgencyIds, billingAgencyIds] = userForCaps?.id
    ? await Promise.all([
        User.listPayrollAgencyIds(userForCaps.id),
        User.listDepartmentAgencyIds(userForCaps.id),
        User.listCredentialingAgencyIds(userForCaps.id),
        User.listBillingAgencyIds(userForCaps.id)
      ])
    : [[], [], [], []];
  const managedBilling = userForCaps?.id && (user?.agencyAccess?.financialAccessOnly || !['provider', 'provider_plus'].includes(roleForCaps)) ? await managedBillingAgencies(userForCaps.id) : [];
  const { accessProfileSchemaReady } = await import('../services/agencyAccessProfiles.service.js');
  const credentialingAgencyIds = await accessProfileSchemaReady() ? rawCredentialingAgencyIds : await expandCredentialingAgencyIds(rawCredentialingAgencyIds);
  const baseCaps = getUserCapabilities(userForCaps);
  const [records, hasClinicalSupervision] = userForCaps?.id
    ? await Promise.all([recordsContext(userForCaps.id), hasClinicalSupervisionHistory(userForCaps.id)])
    : [{ practices: [] }, false];
  const financeIds = await financeAgencyIds(userForCaps);
  const canManagePayroll = roleForCaps === 'super_admin' || (user?.agencyAccess
    ? user.agencyAccess.permissions.has_payroll_access === true : payrollAgencyIds.length > 0);
  const canAccessBudgetManagement =
    canManagePayroll ||
    (user?.agencyAccess ? user.agencyAccess.permissions.has_department_access === true
      : (roleForCaps === 'assistant_admin' && departmentAgencyIds.length > 0) ||
        (roleForCaps === 'provider_plus' && departmentAgencyIds.length > 0));
  const canManageCredentialing = roleForCaps === 'super_admin' || (user?.agencyAccess
    ? user.agencyAccess.permissions.can_manage_credentialing === true : credentialingAgencyIds.length > 0);
  const canManageMedicalBilling =
    roleForCaps === 'super_admin' ||
    (user?.agencyAccess ? user.agencyAccess.permissions.has_billing_access === true
      : !['provider', 'provider_plus'].includes(roleForCaps) && (billingAgencyIds || []).length > 0);
  return {
    payrollAgencyIds,
    departmentAgencyIds,
    credentialingAgencyIds,
    billingAgencyIds,
    billingManagementAgencyIds: [...new Set(managedBilling.map(a => Number(a.billing_manager_id)))],
    managedBillingAgencyIds: [...new Set(managedBilling.map(a => Number(a.id)))],
    capabilities: {
      ...baseCaps,
      canAccessRecordsManager: records.practices.length > 0,
      hasClinicalSupervision,
      canManagePayroll,
      canAccessBudgetManagement,
      canManageCredentialing,
      canManageMedicalBilling,
      canAccessFinanceOperations: financeIds.length > 0 || roleForCaps === 'super_admin',
      canViewMyPayroll: true
    }
  };
}

/**
 * True when the user may manage credentialing for the given agency
 * (direct grant or same affiliated tenant tree).
 */
export async function userHasCredentialingAccessForAgency(userId, agencyId, { role } = {}) {
  if (String(role || '').toLowerCase() === 'super_admin') return true;
  const aid = Number(agencyId || 0);
  const uid = Number(userId || 0);
  if (!uid || !aid) return false;
  const credAgencyIds = await User.listCredentialingAgencyIds(uid);
  if ((credAgencyIds || []).some((id) => Number(id) === aid)) return true;
  const { accessProfileSchemaReady } = await import('../services/agencyAccessProfiles.service.js');
  if (await accessProfileSchemaReady()) return false;
  const expanded = await expandCredentialingAgencyIds(credAgencyIds);
  return expanded.includes(aid);
}

/**
 * Derive a consistent set of capabilities from a user record.
 * This is the server-side source of truth for feature flags / permissions.
 *
 * @param {object|null} user - user record (prefer DB row) with at least { role, status }.
 * @param {object} [options]
 * @param {string} [options.effectiveRole] - Context-aware role override (from req.user.effectiveRole).
 *   When provided, permission decisions use this role instead of user.role. This allows a
 *   club_manager to get work-tenant capabilities (e.g. provider) when in a work-agency context,
 *   or a regular provider to be treated as a club member when in a club (affiliation) context.
 * @returns {object} capabilities object
 */
export function getUserCapabilities(user, { effectiveRole } = {}) {
  // Use effectiveRole when provided; fall back to stored user.role.
  const role = effectiveRole ?? user?.role ?? null;
  const status = user?.status || null;
  const email = String(user?.email || '').trim().toLowerCase();

  // Default deny
  const base = {
    canAccessPlatform: false,
    canViewTraining: false,
    canSignDocuments: false,
    canJoinProgramEvents: false,
    canUseChat: false,
    canManageHiring: false,
    canViewLibrary: false,
    canManageLibrary: false
  };

  if (!user) return base;
  if (status === 'ARCHIVED') return base;
  if (isAssistantIdentity(user)) return minimalAssistantCapabilities();
  if (isQaAuditorIdentity(user)) return qaAuditorCapabilities(user?.qaAuditor?.scopes);

  // Guardian portal accounts: non-clinical access.
  // They should be able to access the platform shell + documents + links/materials, but not admin tooling.
  if (role === 'client_guardian') {
    return {
      ...base,
      canAccessPlatform: true,
      canViewTraining: true, // used for "program materials" in non-clinical programs
      canSignDocuments: true,
      canJoinProgramEvents: true,
      canUseChat: false
    };
  }

  // School staff: portal shell + required waiver / document signing. No payroll or admin tooling.
  if (role === 'school_staff') {
    const access = checkAccess(user, { effectiveRole });
    return {
      ...base,
      canAccessPlatform: !!access.canAccessDashboard,
      canViewTraining: false,
      canSignDocuments: true,
      canJoinProgramEvents: !!access.canAccessDashboard,
      canUseChat: false
    };
  }

  // Existing status-based access model, resolved with the effective role.
  const access = checkAccess(user, { effectiveRole });

  // SSTC-native athletes: non-clinical participants. SSTC eligibility is membership-based;
  // this role only sets home-identity capabilities (no clinical/provider defaults).
  if (role === 'athlete') {
    return {
      ...base,
      canAccessPlatform: !!access.canAccessDashboard,
      canViewTraining: false,
      canSignDocuments: !!access.canAccessDocuments,
      canJoinProgramEvents: !!access.canAccessDashboard,
      canUseChat: false,
      canManageHiring: false,
      canManageChallenges: false
    };
  }

  // NOTE: These are conservative defaults based on current platform behavior.
  // Future roles (e.g., client/participant) can be added here without changing callers.
  const isApprovedEmployee = role === 'approved_employee' || user?.type === 'approved_employee';

  // Access to the app shell (navigation + general pages).
  // (For future: sign-only clients may have this false even if authenticated.)
  const canAccessPlatform = !!access.canAccessDashboard || !!access.canAccessAdmin || isApprovedEmployee;

  // Training visibility (admin training modules + onboarding training + on-demand).
  const canViewTraining = !!access.canAccessTraining || isApprovedEmployee;

  // Document actions (signing + viewing documents).
  const canSignDocuments = !!access.canAccessDocuments;

  // Program/event links (placeholder until programs/events have a dedicated access model).
  const canJoinProgramEvents = canAccessPlatform;

  // Chat feature (placeholder; currently mainly used by privileged roles).
  const canUseChat = canAccessPlatform;

  // Hiring/candidate collaboration tools.
  // Defaults: backoffice roles can manage hiring. Optionally allow any user explicitly flagged.
  const roleNormRaw = String(role || '').toLowerCase().trim();
  // Normalize legacy/variant role strings so capability checks are resilient
  // (especially important if a DB role string drifted during past migrations/imports).
  let roleNorm = roleNormRaw;
  if (email === 'superadmin@plottwistco.com') roleNorm = 'super_admin';
  if (roleNorm === 'superadmin' || roleNorm === 'super-admin' || roleNorm === 'super admin') roleNorm = 'super_admin';
  if (roleNorm === 'clinician') roleNorm = 'provider';

  const hasHiringFlag = user?.has_hiring_access === true || user?.has_hiring_access === 1 || user?.has_hiring_access === '1';
  const canManageHiring = roleNorm === 'super_admin' || (user.agencyAccess
    ? user.agencyAccess.permissions.has_hiring_access === true
    : ['admin', 'support', 'staff'].includes(roleNorm) || hasHiringFlag);

  const hasOutreachFlag = user?.has_outreach_access === true || user?.has_outreach_access === 1 || user?.has_outreach_access === '1';
  const canAccessOutreach = roleNorm === 'super_admin' || (user.agencyAccess
    ? user.agencyAccess.permissions.has_outreach_access === true
    : ['admin', 'support'].includes(roleNorm) || hasOutreachFlag);

  // Cross-tenant Gear / Equipment / Materials (all organization_type=agency tenants).
  // Superadmin always has it; others need an explicit grant (users.has_platform_gear_access).
  const hasPlatformGearFlag =
    user?.has_platform_gear_access === true ||
    user?.has_platform_gear_access === 1 ||
    user?.has_platform_gear_access === '1' ||
    user?.hasPlatformGearAccess === true ||
    user?.hasPlatformGearAccess === 1 ||
    user?.hasPlatformGearAccess === '1';
  const canManagePlatformGear = roleNorm === 'super_admin' || hasPlatformGearFlag;

  // Summit Stats Team Challenge: Program Managers (admin/super_admin) and Team Managers (provider_plus)
  // can manage challenges. club_manager effectiveRole covers users in an affiliation club context.
  // provider_plus = Team Manager / Team Lead when assigned to a team.
  const canManageChallenges = ['admin', 'super_admin', 'provider_plus', 'club_manager'].includes(roleNorm);

  // Organization Library: staff with platform access can browse; admins manage resources.
  const canViewLibrary = canAccessPlatform;
  const canManageLibrary = ['admin', 'assistant_admin', 'super_admin', 'support', 'staff'].includes(roleNorm);

  return {
    ...base,
    canAccessPlatform,
    canViewTraining,
    canSignDocuments,
    canJoinProgramEvents,
    canUseChat,
    canManageHiring,
    canAccessOutreach,
    canManagePlatformGear,
    canManageChallenges,
    canViewLibrary,
    canManageLibrary
  };
}
