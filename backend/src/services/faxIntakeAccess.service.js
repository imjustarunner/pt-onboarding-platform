import pool from '../config/database.js';
import { readAgencyAccess } from './agencyAccessProfiles.service.js';

const denied = () => Object.assign(new Error('Agency intake staff access required.'), { status: 403, safe: true });

export async function assertInboundFaxIntakeAccess(userId, agencyId, db = pool) {
  if (![userId, agencyId].every(value => Number.isSafeInteger(Number(value)) && Number(value) > 0)) throw denied();
  // Use the current stored identity, including when no employment membership exists.
  // Never accept a role or a tenant grant supplied by the request body.
  const [[actor]] = await db.execute(`SELECT u.role,u.is_active,u.is_archived,u.status,
    a.is_active AS agency_active,a.is_archived AS agency_archived
    FROM users u JOIN agencies a ON a.id=? WHERE u.id=? LIMIT 1`, [Number(agencyId), Number(userId)]);
  if (!actor || Number(actor.is_active) !== 1 || Number(actor.is_archived || 0) !== 0
    || Number(actor.agency_active) !== 1 || Number(actor.agency_archived || 0) !== 0
    || ['ARCHIVED','INACTIVE_EMPLOYEE','TERMINATED','TERMINATED_PENDING','INACTIVE'].includes(String(actor.status || '').toUpperCase())) throw denied();
  if (actor.role === 'super_admin') return;
  const access = await readAgencyAccess(userId, agencyId, db);
  // Effective tenant roles can come from membership or explicit platform/legacy
  // grants. Billing-only access does not authorize confidential intake review.
  if (!access || access.financialAccessOnly || !['admin','support'].includes(access.role)) throw denied();
}
