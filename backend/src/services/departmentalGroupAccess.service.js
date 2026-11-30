import pool from '../config/database.js';
import { activeDepartmentalStaff, departmentalGroupKeysForUser, normalizeDepartmentalGroupKey } from './departmentalGroupPolicy.js';
import { accessProfileSchemaReady, readAgencyAccess } from './agencyAccessProfiles.service.js';
import { canAccessPeopleOperations } from './peopleOperationsAccess.service.js';
export { DEPARTMENTAL_GROUPS, groupKeyForIdentity, departmentalGroupKeysForUser } from './departmentalGroupPolicy.js';

export async function listUserDepartmentalGroupKeys({ agencyId, userId, db = pool }) {
  if (!Number(agencyId) || !Number(userId)) return [];
  const [rows] = await db.execute(`SELECT u.*,ua.agency_role,ua.is_active AS membership_active,
    a.organization_type,a.account_owner_user_id,
    ua.has_payroll_access,ua.has_billing_access,ua.can_manage_credentialing
    FROM users u JOIN user_agencies ua ON ua.user_id=u.id
    JOIN agencies a ON a.id=ua.agency_id AND a.is_active=1 AND COALESCE(a.is_archived,0)=0
    WHERE u.id=? AND ua.agency_id=? LIMIT 1`, [userId, agencyId]);
  const keys = departmentalGroupKeysForUser(await scopeDepartmentalStaff(rows[0], agencyId, db))
    .filter(key => key !== 'people_operations');
  const owner = rows[0];
  if (activeDepartmentalStaff(owner) && Number(owner.account_owner_user_id) === Number(userId)
    && ['life_coach', 'consultant'].includes(owner.organization_type) && !keys.includes('support')) keys.push('support');
  // Use the current company grant for both direct and platform-only staff.
  if (await canAccessPeopleOperations(userId, agencyId, db)) keys.push('people_operations');
  return keys;
}

export async function scopeDepartmentalStaff(row, agencyId, db = pool) {
  if (!row || !await accessProfileSchemaReady(db)) return row;
  const access = await readAgencyAccess(row.id, agencyId, db);
  if (!access) return {...row, membership_active:0};
  return {...row, ...access.permissions, agency_role:row.role === 'super_admin' ? 'super_admin' : access.role, agencyAccess:access};
}

export async function canAccessDepartmentalGroup({ agencyId, userId, groupKey, db = pool }) {
  const key = normalizeDepartmentalGroupKey(groupKey);
  return !!key && (await listUserDepartmentalGroupKeys({ agencyId, userId, db })).includes(key);
}

export async function assertDepartmentalGroupAccess(args) {
  if (!await canAccessDepartmentalGroup(args)) throw Object.assign(new Error('You do not have access to this agency group mailbox.'), {
    status: 403, code: 'DEPARTMENTAL_GROUP_ACCESS_REQUIRED'
  });
}
