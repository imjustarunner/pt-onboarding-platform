import pool from '../config/database.js';
import { activeDepartmentalStaff, departmentalGroupKeysForUser, normalizeDepartmentalGroupKey } from './departmentalGroupPolicy.js';
import { accessProfileSchemaReady, readAgencyAccess, readAgencyAccessBatch } from './agencyAccessProfiles.service.js';
import { canAccessPeopleOperations } from './peopleOperationsAccess.service.js';
import { isStaffAccount, isInactiveStaffAccount } from '../utils/staffEligibility.js';
export { DEPARTMENTAL_GROUPS, groupKeyForIdentity, departmentalGroupKeysForUser } from './departmentalGroupPolicy.js';

const enabled = value => [true, 1, '1'].includes(value);

export async function listUserDepartmentalGroupKeysBatch({ agencyIds, userId, db = pool, accessByAgency = null }) {
  const uid = Number(userId);
  const ids = [...new Set((agencyIds || []).map(Number).filter(n => Number.isSafeInteger(n) && n > 0))];
  const result = new Map(ids.map(id => [id, []]));
  if (!Number.isSafeInteger(uid) || uid < 1 || !ids.length) return result;
  const profilesReady = await accessProfileSchemaReady(db);
  const [membershipRows, userRows, resolvedAccess] = await Promise.all([
    db.execute(`SELECT u.*,ua.agency_id,ua.agency_role,ua.is_active AS membership_active,
      a.organization_type,a.account_owner_user_id,
      ua.has_payroll_access,ua.has_billing_access,ua.can_manage_credentialing
      FROM users u JOIN user_agencies ua ON ua.user_id=u.id
      JOIN agencies a ON a.id=ua.agency_id AND a.is_active=1 AND COALESCE(a.is_archived,0)=0
      WHERE u.id=? AND ua.agency_id IN (${ids.map(() => '?').join(',')})`, [uid, ...ids]).then(([rows]) => rows),
    db.execute(`SELECT u.id,u.role,u.email,u.work_email,u.is_active,u.is_archived,
      u.is_assistant_account,u.is_demo,u.status,u.has_hiring_access
      FROM users u WHERE u.id=? AND u.is_active=1 AND COALESCE(u.is_archived,0)=0
        AND COALESCE(u.is_demo,0)=0 AND u.terminated_at IS NULL LIMIT 1`, [uid]).then(([rows]) => rows),
    profilesReady
      ? (accessByAgency instanceof Map ? Promise.resolve(accessByAgency) : readAgencyAccessBatch(uid, ids, db))
      : Promise.resolve(null)
  ]);
  const byAgency = new Map(membershipRows.map(row => [Number(row.agency_id), row]));
  const rawActor = userRows[0] || null;
  const activePoActor = rawActor && isStaffAccount(rawActor) && !isInactiveStaffAccount(rawActor) && !enabled(rawActor.is_demo)
    && ['ACTIVE', 'ACTIVE_EMPLOYEE', 'COMPLETED'].includes(String(rawActor.status || '').toUpperCase()) ? rawActor : null;
  for (const agencyId of ids) {
    const row = byAgency.get(agencyId) || null;
    const access = profilesReady ? (resolvedAccess?.get(agencyId) || null) : null;
    const scoped = !row ? null
      : !profilesReady ? row
      : !access ? { ...row, membership_active: 0 }
      : { ...row, ...access.permissions, agency_role: row.role === 'super_admin' ? 'super_admin' : access.role, agencyAccess: access };
    const keys = departmentalGroupKeysForUser(scoped).filter(key => key !== 'people_operations');
    if (activeDepartmentalStaff(row) && Number(row.account_owner_user_id) === uid
      && ['life_coach', 'consultant'].includes(row.organization_type) && !keys.includes('support')) keys.push('support');
    const poAllowed = !!activePoActor && (
      activePoActor.role === 'super_admin'
      || (profilesReady
        ? enabled(access?.permissions?.has_hiring_access)
        : (enabled(activePoActor.has_hiring_access) && !!row && row.membership_active !== 0))
    );
    if (poAllowed) keys.push('people_operations');
    result.set(agencyId, keys);
  }
  return result;
}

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
