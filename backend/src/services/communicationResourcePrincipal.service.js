import pool from '../config/database.js';
import User from '../models/User.model.js';
import { accessProfileSchemaReady, readAgencyAccess, readAgencyAccessBatch } from './agencyAccessProfiles.service.js';
import { isInactiveStaffAccount, isStaffAccount } from '../utils/staffEligibility.js';
import { isAssistantIdentity } from '../utils/assistantBoundaryPolicy.js';
import { AGENCY_ACCESS_FIELDS, accessEnabled } from '../utils/agencyAccessPolicy.js';
import { hasUsableCommunicationAgencyGrant } from '../utils/communicationAgencyGrant.js';

const unavailable = () => Object.assign(new Error('Conversation not found'), { status: 404 });
const positiveId = value => Number.isSafeInteger(Number(value)) && Number(value) > 0;
const roleName = value => String(value || '').trim().toLowerCase();
const allMailRoles = new Set(['super_admin', 'admin', 'support']);
const reminderRoles = new Set([...allMailRoles, 'clinical_practice_assistant']);
// Match agencyAccessProfiles.baseline: these five legacy permissions live on
// the selected membership; the other legacy fields live on the raw account.
const membershipPermissionFields = new Set(['has_payroll_access', 'has_billing_access',
  'has_department_access', 'can_manage_credentialing', 'is_marketing_contact']);

// A deliberately narrowed demo session must not regain privileges from its
// underlying employee record. Only the communication grants common to the
// resource role and the signed demo role are retained.
function demoCommunicationRole(resourceRole, sessionRole) {
  if (allMailRoles.has(resourceRole) && allMailRoles.has(sessionRole)) return resourceRole;
  if (reminderRoles.has(resourceRole) && reminderRoles.has(sessionRole)) return 'clinical_practice_assistant';
  return allMailRoles.has(sessionRole) || reminderRoles.has(sessionRole) ? 'provider' : sessionRole;
}

/** Resolve an authenticated actor against the persisted conversation's agency.
 * The selected browser tenant and its effective role are never an authority for
 * this resource. restrictBroadMailboxRole is a trusted Quick View restriction:
 * it removes generic role-wide mailbox access while preserving the real user's
 * existing department/group grants. Never read it from a request body/query.
 */
export async function resolveCommunicationResourcePrincipal(user, agencyId, { restrictBroadMailboxRole = false } = {}) {
  const uid = Number(user?.id), aid = Number(agencyId);
  if (!positiveId(uid) || !positiveId(aid) || isAssistantIdentity(user)) throw unavailable();
  const current = await User.findById(uid, { raw: true });
  if (!current || isInactiveStaffAccount(current) || isAssistantIdentity(current)) throw unavailable();

  // Global superadmin is deliberate, fresh and not granted by a company profile.
  // A Quick View PIN or a narrowed demo principal cannot recover that authority.
  if (!restrictBroadMailboxRole && user.demoMode !== true
    && roleName(current.role) === 'super_admin' && roleName(user.role) === 'super_admin') {
    return { principal: { ...user, role: 'super_admin', effectiveRole: 'super_admin',
      platformRole: 'super_admin', agencyId: aid, scopedAgencyId: aid }, access: null };
  }

  let access = null, role, resourcePermissions;
  if (isStaffAccount(current) && await accessProfileSchemaReady()) {
    access = await readAgencyAccess(uid, aid);
    if (!hasUsableCommunicationAgencyGrant(access)) throw unavailable();
    role = roleName(access.role);
    resourcePermissions = access.permissions;
  } else {
    // Compatibility for an explicitly disabled/older access-profile rollout and
    // for nonemployee accounts. Use this resource's fresh membership and role,
    // never a cached membership or the incoming selected-tenant role.
    const [[membership]] = await pool.execute(`SELECT ua.*
      FROM user_agencies ua JOIN agencies a ON a.id=ua.agency_id
      WHERE ua.user_id=? AND ua.agency_id=? AND COALESCE(ua.is_active,1)=1
        AND a.is_active=1 AND COALESCE(a.is_archived,0)=0 LIMIT 1`, [uid, aid]);
    if (!membership) throw unavailable();
    // A stale employment override must not turn a now-family/school account
    // into an employee administrator. Such accounts keep their current role.
    const employee = isStaffAccount(current);
    role = roleName(employee ? membership.agency_role || current.role : current.role);
    if (role === 'super_admin') role = 'admin';
    resourcePermissions = Object.fromEntries(AGENCY_ACCESS_FIELDS.map(({ key }) =>
      [key, accessEnabled((employee && membershipPermissionFields.has(key) ? membership : current)[key])]));
    if (employee) {
      resourcePermissions.has_hiring_access ||= ['admin', 'super_admin', 'support', 'staff'].includes(roleName(current.role))
        || ['admin', 'support', 'staff'].includes(roleName(membership.agency_role));
      resourcePermissions.has_outreach_access ||= ['admin', 'super_admin', 'support'].includes(roleName(current.role))
        || ['admin', 'support'].includes(roleName(membership.agency_role));
    }
  }
  if (restrictBroadMailboxRole) role = 'provider';
  else if (user.demoMode === true) role = demoCommunicationRole(role, roleName(user.role));

  // Only access fields are copied from current policy. Password/security fields
  // from the raw account are never copied into the request principal.
  // Write every agency permission, including false. An empty/partial map would
  // let a downstream raw user reload retain privileges outside this ceiling.
  const permissions = Object.fromEntries(AGENCY_ACCESS_FIELDS.map(({ key }) =>
    [key, accessEnabled(resourcePermissions?.[key])
      && (!(restrictBroadMailboxRole || user.demoMode === true) || accessEnabled(user[key]))]));
  // Keep a scoped result even during legacy rollout. Otherwise a downstream
  // User.findById in the async context could recover the raw global role.
  const effectiveAccess = { ...(access || {}), role, permissions };
  return {
    principal: { ...user, ...permissions, role, effectiveRole: role,
      platformRole: current.role, agencyId: aid, scopedAgencyId: aid,
      agencyScopeResolved: true, agencyAccess: effectiveAccess },
    access: effectiveAccess
  };
}

/** Batch-resolve an authenticated actor across multiple agencies in one pass.
 * Preserves the exact per-agency authorization, demo narrowing, and permission
 * clamping semantics of resolveCommunicationResourcePrincipal. Unauthorized or
 * revoked agencies are omitted from the returned Map. */
export async function resolveCommunicationResourcePrincipalsBatch(user, agencyIds, { restrictBroadMailboxRole = false } = {}) {
  const uid = Number(user?.id);
  const ids = [...new Set((agencyIds || []).map(Number).filter(positiveId))];
  const resolved = new Map();
  if (!positiveId(uid) || !ids.length || isAssistantIdentity(user)) return { resolved, rawAccessByAgency: null };
  const current = await User.findById(uid, { raw: true });
  if (!current || isInactiveStaffAccount(current) || isAssistantIdentity(current)) return { resolved, rawAccessByAgency: null };

  if (!restrictBroadMailboxRole && user.demoMode !== true
    && roleName(current.role) === 'super_admin' && roleName(user.role) === 'super_admin') {
    for (const aid of ids) {
      resolved.set(aid, {
        principal: { ...user, role: 'super_admin', effectiveRole: 'super_admin',
          platformRole: 'super_admin', agencyId: aid, scopedAgencyId: aid },
        access: null
      });
    }
    return { resolved, rawAccessByAgency: null };
  }

  const employee = isStaffAccount(current);
  const profilesReady = employee && await accessProfileSchemaReady();
  let rawAccessByAgency = null;
  let membershipsByAgency = null;
  if (profilesReady) {
    rawAccessByAgency = await readAgencyAccessBatch(uid, ids);
  } else {
    const [rows] = await pool.execute(`SELECT ua.*
      FROM user_agencies ua JOIN agencies a ON a.id=ua.agency_id
      WHERE ua.user_id=? AND ua.agency_id IN (${ids.map(() => '?').join(',')})
        AND COALESCE(ua.is_active,1)=1 AND a.is_active=1 AND COALESCE(a.is_archived,0)=0`, [uid, ...ids]);
    membershipsByAgency = new Map(rows.map(row => [Number(row.agency_id), row]));
  }

  for (const aid of ids) {
    let access = null, role, resourcePermissions;
    if (profilesReady) {
      access = rawAccessByAgency.get(aid) || null;
      if (!hasUsableCommunicationAgencyGrant(access)) continue;
      role = roleName(access.role);
      resourcePermissions = access.permissions;
    } else {
      const membership = membershipsByAgency.get(aid);
      if (!membership) continue;
      role = roleName(employee ? membership.agency_role || current.role : current.role);
      if (role === 'super_admin') role = 'admin';
      resourcePermissions = Object.fromEntries(AGENCY_ACCESS_FIELDS.map(({ key }) =>
        [key, accessEnabled((employee && membershipPermissionFields.has(key) ? membership : current)[key])]));
      if (employee) {
        resourcePermissions.has_hiring_access ||= ['admin', 'super_admin', 'support', 'staff'].includes(roleName(current.role))
          || ['admin', 'support', 'staff'].includes(roleName(membership.agency_role));
        resourcePermissions.has_outreach_access ||= ['admin', 'super_admin', 'support'].includes(roleName(current.role))
          || ['admin', 'support'].includes(roleName(membership.agency_role));
      }
    }
    if (restrictBroadMailboxRole) role = 'provider';
    else if (user.demoMode === true) role = demoCommunicationRole(role, roleName(user.role));

    const permissions = Object.fromEntries(AGENCY_ACCESS_FIELDS.map(({ key }) =>
      [key, accessEnabled(resourcePermissions?.[key])
        && (!(restrictBroadMailboxRole || user.demoMode === true) || accessEnabled(user[key]))]));
    const effectiveAccess = { ...(access || {}), role, permissions };
    resolved.set(aid, {
      principal: { ...user, ...permissions, role, effectiveRole: role,
        platformRole: current.role, agencyId: aid, scopedAgencyId: aid,
        agencyScopeResolved: true, agencyAccess: effectiveAccess },
      access: effectiveAccess
    });
  }
  return { resolved, rawAccessByAgency };
}
