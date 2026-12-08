import pool from '../config/database.js';
import { createHash } from 'node:crypto';
import { normalizeSmsPhone } from '../utils/smsThreadIdentity.js';

// Snapshot the intended guardian and their current account address before the
// provider call. A phone-only or additional-contact SMS never supplies a target.
export async function beginGuardianSmsTracking(delivery, db = pool) {
  const target = delivery.guardianFailureTarget;
  if (!target) return null;
  const [result] = await db.execute(`INSERT INTO guardian_sms_failure_notices
    (agency_id,client_id,guardian_user_id,number_id,purpose,sender_number,phone_hash,email_hash,preference_revision,state)
    SELECT ?,cg.client_id,cg.guardian_user_id,?,?,?,UNHEX(SHA2(?,256)),UNHEX(SHA2(NULLIF(LOWER(TRIM(u.email)),''),256)),
      IF(COALESCE(p.enabled,1)=1,COALESCE(p.revision,0),-1),'submitting'
    FROM client_guardians cg JOIN users u ON u.id=cg.guardian_user_id
    LEFT JOIN guardian_sms_failure_email_preferences p ON p.agency_id=? AND p.guardian_user_id=u.id
    WHERE cg.client_id=? AND cg.guardian_user_id=? AND cg.access_enabled=1
      AND COALESCE(cg.relationship_type,'guardian') <> 'self' AND u.is_active=1 AND COALESCE(u.is_archived,0)=0
      AND u.terminated_at IS NULL`,
  [delivery.agencyId,target.numberId,delivery.purpose,delivery.from,delivery.to,delivery.agencyId,target.clientId,target.guardianId]);
  return result.affectedRows ? result.insertId : null;
}

export async function finishGuardianSmsTracking(id, state, sid = null, db = pool) {
  const smsStatus = state === 'waiting' ? 'accepted' : state;
  if (id) await db.execute("UPDATE guardian_sms_failure_notices SET state=?,sms_status=?,provider_sid=? WHERE id=? AND state='submitting'", [state,smsStatus,sid,id]);
}

export async function assertGuardianFailureEmailEnvelope({noticeId,agencyId,clientId,userId,to,cc,bcc}, db = pool) {
  if (!noticeId || cc || bcc || typeof to !== 'string') throw new Error('Invalid SMS failure notice envelope.');
  const [[current]] = await db.execute(`SELECT n.phone_hash,COALESCE(NULLIF(u.phone_number,''),NULLIF(u.personal_phone,''),u.work_phone) current_phone
    FROM guardian_sms_failure_notices n
    JOIN client_guardians cg ON cg.client_id=n.client_id AND cg.guardian_user_id=n.guardian_user_id AND cg.access_enabled=1
    JOIN users u ON u.id=cg.guardian_user_id AND u.is_active=1 AND COALESCE(u.is_archived,0)=0 AND u.terminated_at IS NULL
    LEFT JOIN guardian_sms_failure_email_preferences p ON p.agency_id=n.agency_id AND p.guardian_user_id=u.id
    WHERE n.id=? AND n.state='sending' AND n.sms_status='failed' AND n.agency_id=? AND n.client_id=? AND n.guardian_user_id=?
      AND COALESCE(p.enabled,1)=1 AND n.preference_revision=COALESCE(p.revision,0)
      AND n.email_hash=UNHEX(SHA2(LOWER(TRIM(u.email)),256)) AND n.email_hash=UNHEX(SHA2(LOWER(TRIM(?)),256))`,
  [noticeId,agencyId,clientId,userId,to]);
  const phone = normalizeSmsPhone(current?.current_phone);
  if (!phone || !createHash('sha256').update(phone).digest().equals(current.phone_hash)) {
    throw new Error('SMS failure notice recipient or preference changed.');
  }
}
