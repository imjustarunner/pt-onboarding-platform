import pool from '../config/database.js';
import { familyContactHash } from '../utils/familyNotificationChoices.js';
import { utcMysqlToIso } from '../utils/zonedWallTime.util.js';

export async function readSchedulingEmailChoice({ agencyId, clientId, to, guardianUserId, after }, db = pool) {
  if (!agencyId || !clientId || !to) return null;
  const [rows] = await db.execute(`
    SELECT p.enabled,p.updated_at,p.guardian_user_id
    FROM guardian_scheduling_email_preferences p
    JOIN client_guardians cg ON cg.guardian_user_id=p.guardian_user_id AND cg.client_id=? AND cg.access_enabled=1
    JOIN users u ON u.id=p.guardian_user_id AND u.is_active=1 AND u.terminated_at IS NULL
    WHERE p.agency_id=? AND p.recipient_hash=? AND LOWER(TRIM(u.email))=?
      AND COALESCE(JSON_UNQUOTE(JSON_EXTRACT(cg.permissions_json,'$.noContact')),'false') NOT IN ('true','1')
      AND COALESCE(JSON_UNQUOTE(JSON_EXTRACT(cg.permissions_json,'$.relationshipRevoked')),'false') NOT IN ('true','1')
      AND COALESCE(u.is_archived,0)=0
      AND (u.status_expires_at IS NULL OR u.status_expires_at>UTC_TIMESTAMP())
      AND (? IS NULL OR p.guardian_user_id=?)
      AND NOT EXISTS (
        SELECT 1 FROM client_guardians other JOIN users ou ON ou.id=other.guardian_user_id
        WHERE other.client_id=cg.client_id AND other.access_enabled=1 AND ou.is_active=1
          AND ou.id<>u.id AND LOWER(TRIM(ou.email))=LOWER(TRIM(u.email))
      )`,
    [clientId, agencyId, familyContactHash(to), String(to).trim().toLowerCase(), guardianUserId || null, guardianUserId || null]);
  const row = Array.isArray(rows) && rows.length === 1 && [0, 1, false, true].includes(rows[0].enabled) ? rows[0] : null;
  const asTime = value => value instanceof Date ? +value : Date.parse(utcMysqlToIso(value) || value);
  if (!row || (after && !(asTime(row.updated_at) > asTime(after)))) return null;
  return { enabled: Number(row.enabled) === 1, guardianUserId: Number(row.guardian_user_id), updatedAt: row.updated_at };
}

export async function saveSchedulingEmailChoice({ agencyId, guardianUserId, email, enabled, actorUserId }, database = pool) {
  if (typeof enabled !== 'boolean' || !email || !actorUserId) throw Object.assign(new Error('Choose a valid email preference for the current address.'), { status: 400 });
  const db = await database.getConnection();
  try {
    await db.beginTransaction();
    await db.execute(`INSERT INTO guardian_scheduling_email_preferences
      (agency_id,guardian_user_id,recipient_hash,enabled,updated_at) VALUES (?,?,?,?,UTC_TIMESTAMP(6))
      ON DUPLICATE KEY UPDATE recipient_hash=VALUES(recipient_hash),enabled=VALUES(enabled),updated_at=UTC_TIMESTAMP(6)`,
    [agencyId, guardianUserId, familyContactHash(email), enabled ? 1 : 0]);
    await db.execute(`INSERT INTO user_activity_log (user_id,agency_id,action_type,metadata)
      VALUES (?,?,'guardian_scheduling_email_updated',?)`,
    [actorUserId, agencyId, JSON.stringify({ guardianUserId, enabled, scope: 'agency_linked_dependents' })]);
    await db.commit();
  } catch (error) {
    await db.rollback();
    throw error;
  } finally {
    db.release();
  }
}
