import { requiresHireActivation } from './hirePortalToken.js';
import { isAccountDisabled } from './accountAccess.js';
import { isAssistantIdentity } from './assistantBoundaryPolicy.js';
import { isQaAuditorIdentity } from './qaAuditorPolicy.js';

/**
 * Access Control Helper
 * Determines what a user can access based on their status and permission attributes
 */

/**
 * Check if user has provider access (either through role or permission attribute)
 * @param {Object} user - User object with role and has_provider_access fields
 * @returns {boolean} Whether user has provider access
 */
export function hasProviderAccess(user) {
  if (!user) return false;
  
  // Direct provider role
  if (user.role === 'provider') {
    return true;
  }
  
  // Staff with provider access attribute
  if (user.role === 'staff' && user.has_provider_access) {
    return true;
  }
  
  // Admin and super_admin always have provider access
  if (user.role === 'admin' || user.role === 'super_admin') {
    return true;
  }
  
  return false;
}

/**
 * Check if user has staff access (either through role or permission attribute)
 * @param {Object} user - User object with role and has_staff_access fields
 * @returns {boolean} Whether user has staff access
 */
export function hasStaffAccess(user) {
  if (!user) return false;
  
  // Direct staff role
  if (user.role === 'staff' || user.role === 'support') {
    return true;
  }
  
  // Provider with staff access attribute
  if (user.role === 'provider' && user.has_staff_access) {
    return true;
  }
  
  // Admin and super_admin always have staff access
  if (user.role === 'admin' || user.role === 'super_admin') {
    return true;
  }
  
  return false;
}

/**
 * Check user access permissions based on status.
 *
 * @param {Object} user - User object with at least { role, status }.
 * @param {Object} [options]
 * @param {string} [options.effectiveRole] - Context-aware role override (from req.user.effectiveRole).
 *   When provided, used instead of user.role for permission decisions. Allows a club_manager
 *   to act as their work role in a work-agency context, or a work-role user to be treated as
 *   a club member/manager in a club (affiliation) context.
 * @returns {Object} Access permissions object
 */
export function checkAccess(user, { effectiveRole } = {}) {
  if (!user) {
    return {
      canAccessOnDemand: false,
      canAccessDashboard: false,
      canAccessTraining: false,
      canAccessDocuments: false,
      canAccessAdmin: false
    };
  }

  const status = user.status;
  // Use effectiveRole when provided (context-aware); fall back to stored role.
  const userRole = effectiveRole ?? user.role;

  if (isAssistantIdentity(user)) return {
    canAccessOnDemand: false,
    canAccessDashboard: ![false, 0, '0'].includes(user.is_active)
      && ![true, 1, '1'].includes(user.is_archived)
      && !['ARCHIVED', 'INACTIVE_EMPLOYEE', 'TERMINATED_PENDING', 'TERMINATED'].includes(status),
    canAccessTraining: false,
    canAccessDocuments: false,
    canAccessAdmin: false
  };

  if (isQaAuditorIdentity(user)) return {
    canAccessOnDemand: false,
    canAccessDashboard: ![false, 0, '0'].includes(user.is_active)
      && ![true, 1, '1'].includes(user.is_archived)
      && !['ARCHIVED', 'INACTIVE_EMPLOYEE', 'TERMINATED_PENDING', 'TERMINATED'].includes(status),
    canAccessTraining: false,
    canAccessDocuments: false,
    canAccessAdmin: false
  };

  // Family accounts are not employees. A password that can sign in must also open
  // the family portal. Employee statuses such as PENDING_SETUP were leaving
  // guardians signed in and then blocking every dashboard request.
  const familyRole = ['client_guardian', 'guardian', 'client'].includes(String(user.role || '').toLowerCase());
  const familyPasswordReady = status !== 'PENDING_SETUP' || (user.password_hash != null && user.password_hash !== '');
  if (familyRole && familyPasswordReady && !isAccountDisabled(user) && status !== 'PROSPECTIVE') {
    return {
      canAccessOnDemand: false,
      canAccessDashboard: true,
      canAccessTraining: false,
      canAccessDocuments: true,
      canAccessAdmin: false
    };
  }

  // Superadmins have full access regardless of status (except terminal states)
  if (userRole === 'super_admin' && status !== 'ARCHIVED' && status !== 'INACTIVE_EMPLOYEE') {
    return {
      canAccessOnDemand: true,
      canAccessDashboard: true,
      canAccessTraining: true,
      canAccessDocuments: true,
      canAccessAdmin: true
    };
  }

  // Summit Stats club context: club_manager effectiveRole means the user is operating as a club
  // leader inside an affiliation agency. Give dashboard access only — no work-tenant surfaces.
  // This also correctly handles a work-role user whose effectiveRole resolved to 'manager'
  // via inferLegacyClubRole — the club_role values ('member','manager','assistant_manager') fall
  // through to the status-based switch below, which grants them normal employee access.
  if (userRole === 'club_manager' && status !== 'ARCHIVED' && status !== 'INACTIVE_EMPLOYEE') {
    return {
      canAccessOnDemand: false,
      canAccessDashboard: true,
      canAccessTraining: false,
      canAccessDocuments: false,
      canAccessAdmin: false
    };
  }

  // SSTC-native athletes: non-clinical participants. Platform shell + dashboard only;
  // clinical training/admin stay off. PENDING_SETUP still blocked via status switch below
  // when status is not yet ready — athletes with usable statuses get SSTC surfaces.
  if (userRole === 'athlete' && status !== 'ARCHIVED' && status !== 'INACTIVE_EMPLOYEE' && status !== 'PENDING_SETUP' && status !== 'PROSPECTIVE') {
    return {
      canAccessOnDemand: false,
      canAccessDashboard: true,
      canAccessTraining: false,
      canAccessDocuments: true,
      canAccessAdmin: false
    };
  }

  // Base access permissions based on status
  let canAccessOnDemand = false;
  let canAccessDashboard = false;
  let canAccessTraining = false;
  let canAccessDocuments = false;
  let canAccessAdmin = false;

  switch (status) {
    case 'PROSPECTIVE':
      // Internal-only applicant stage: candidate should not have platform access.
      canAccessOnDemand = false;
      canAccessDashboard = false;
      canAccessTraining = false;
      canAccessDocuments = false;
      canAccessAdmin = false;
      break;

    case 'PENDING_SETUP':
      // Token portal only until account/password setup
      canAccessOnDemand = false;
      canAccessDashboard = false;
      canAccessTraining = false;
      canAccessDocuments = false;
      canAccessAdmin = false;
      break;

    case 'PREHIRE_OPEN':
      // Prefer hire token portal; limited dashboard only as fallback
      canAccessOnDemand = false;
      canAccessDashboard = true;
      canAccessTraining = true;
      canAccessDocuments = true;
      canAccessAdmin = false;
      break;

    case 'PREHIRE_REVIEW':
      // Waiting + hire portal resources; not full employee surfaces
      canAccessOnDemand = false;
      canAccessDashboard = true;
      canAccessTraining = false;
      canAccessDocuments = false;
      canAccessAdmin = false;
      break;

    case 'ONBOARDING':
      // Onboarding training and tasks
      canAccessOnDemand = false;
      canAccessDashboard = true; // Onboarding content
      canAccessTraining = true; // Onboarding training only
      canAccessDocuments = true; // Onboarding documents only
      canAccessAdmin = false;
      break;

    case 'ACTIVE_EMPLOYEE':
      // Full access including on-demand
      canAccessOnDemand = true;
      canAccessDashboard = true;
      canAccessTraining = true; // All training + on-demand
      canAccessDocuments = true; // All documents
      canAccessAdmin = userRole === 'admin' || userRole === 'super_admin' || userRole === 'support';
      break;

    case 'TERMINATED_PENDING':
      // 7-day grace period - same access as ACTIVE_EMPLOYEE
      canAccessOnDemand = true;
      canAccessDashboard = true;
      canAccessTraining = true; // All training + on-demand
      canAccessDocuments = true; // All documents
      canAccessAdmin = userRole === 'admin' || userRole === 'super_admin' || userRole === 'support';
      break;

    case 'ARCHIVED':
      // No access
      canAccessOnDemand = false;
      canAccessDashboard = false;
      canAccessTraining = false;
      canAccessDocuments = false;
      canAccessAdmin = false;
      break;

    case 'INACTIVE_EMPLOYEE':
      canAccessOnDemand = false;
      canAccessDashboard = false;
      canAccessTraining = false;
      canAccessDocuments = false;
      canAccessAdmin = false;
      break;

    default:
      // Unknown status - default to no access for safety
      console.warn(`Unknown user status: ${status} for user ${user.id}`);
      canAccessOnDemand = false;
      canAccessDashboard = false;
      canAccessTraining = false;
      canAccessDocuments = false;
      canAccessAdmin = false;
  }

  return {
    canAccessOnDemand,
    canAccessDashboard,
    canAccessTraining,
    canAccessDocuments,
    canAccessAdmin
  };
}

/**
 * Check if user can login based on status
 * @param {Object} user - User object with status and password_hash fields
 * @returns {boolean} Whether user can login
 */
export function canLogin(user) {
  if (!user || isAccountDisabled(user) || requiresHireActivation(user)) return false;

  const status = user.status;
  const userRole = user.role;

  // Superadmins can always login (except terminal account states)
  if (userRole === 'super_admin' && status !== 'ARCHIVED' && status !== 'INACTIVE_EMPLOYEE') {
    return true;
  }

  // ARCHIVED / inactive users cannot login
  if (status === 'ARCHIVED' || status === 'INACTIVE_EMPLOYEE') {
    return false;
  }

  // PROSPECTIVE users are internal-only candidates; do not allow login yet.
  if (status === 'PROSPECTIVE') {
    return false;
  }

  // PENDING_SETUP users can only login if they have a password set
  if (status === 'PENDING_SETUP') {
    return user.password_hash !== null && user.password_hash !== undefined;
  }

  // All other statuses can login
  return true;
}

/**
 * Check if user's access has expired (for TERMINATED_PENDING)
 * @param {Object} user - User object with status and termination_date fields
 * @returns {boolean} Whether access has expired
 */
export function isAccessExpired(user) {
  if (!user || user.status !== 'TERMINATED_PENDING') {
    return false;
  }

  if (!user.termination_date) {
    return false;
  }

  const terminationDate = new Date(user.termination_date);
  const sevenDaysLater = new Date(terminationDate.getTime() + 7 * 24 * 60 * 60 * 1000);
  const now = new Date();

  return now > sevenDaysLater;
}
