import pool from '../config/database.js';

/** Invitation status is child-specific; an enabled link is not a signed enrollment. */
export async function guardianAccountStatuses({ clientId, guardians = [], db = pool }) {
  if (!guardians.length) return [];
  const [rows] = await db.execute(`SELECT cg.guardian_user_id,
      (NULLIF(u.password_hash,'') IS NOT NULL AND NULLIF(u.temporary_password_hash,'') IS NULL) AS password_setup_complete,
      i.id AS invitation_id, i.status AS enrollment_status, i.expires_at AS invitation_expires_at
      , comm.delivery_status AS mail_status, COALESCE(comm.sent_at,comm.generated_at) AS mail_at,
      JSON_UNQUOTE(JSON_EXTRACT(comm.metadata,'$.testInboxRedirect')) AS mail_redirect,
      CASE WHEN JSON_UNQUOTE(JSON_EXTRACT(comm.metadata,'$.testInboxRedirect'))='true'
        THEN JSON_UNQUOTE(JSON_EXTRACT(comm.metadata,'$.originalTo')) ELSE comm.recipient_address END AS mail_address,
      attempt.recipient_email AS attempt_address,
      IF(i.accepted_user_id=u.id OR JSON_EXTRACT(cg.permissions_json,'$.coGuardianInviteId')=i.id,attempt.delivery_status,NULL) AS attempt_status,
      IF(i.accepted_user_id=u.id OR JSON_EXTRACT(cg.permissions_json,'$.coGuardianInviteId')=i.id,attempt.created_at,NULL) AS attempt_at
    FROM client_guardians cg
    JOIN clients c ON c.id = cg.client_id
    JOIN users u ON u.id = cg.guardian_user_id
    LEFT JOIN co_guardian_invites i ON i.id = (
      SELECT MAX(ci.id) FROM co_guardian_invites ci
      JOIN co_guardian_invite_clients ic ON ic.invite_id = ci.id
      WHERE ic.client_id = cg.client_id AND ci.agency_id = c.agency_id
        AND (ci.accepted_user_id = u.id OR JSON_EXTRACT(cg.permissions_json,'$.coGuardianInviteId')=ci.id
          OR (cg.relationship_type <> 'self' AND ci.accepted_user_id IS NULL AND LOWER(TRIM(ci.invited_email)) COLLATE utf8mb4_unicode_ci = LOWER(TRIM(u.email)) COLLATE utf8mb4_unicode_ci)))
    LEFT JOIN co_guardian_invite_deliveries attempt ON attempt.id=(
      SELECT MAX(d.id) FROM co_guardian_invite_deliveries d WHERE d.invite_id=i.id)
    LEFT JOIN user_communications comm ON comm.id=(
      SELECT uc.id FROM user_communications uc WHERE uc.agency_id=c.agency_id
      AND uc.client_id=cg.client_id AND uc.user_id=u.id AND uc.channel='email'
      AND uc.template_type IN ('portal_migration_invite','hub_portal_invite')
      ORDER BY uc.generated_at DESC,uc.id DESC LIMIT 1)
    WHERE cg.client_id = ?`, [Number(clientId)]);
  const statuses = new Map(rows.map(row => [Number(row.guardian_user_id), row]));
  return guardians.map(guardian => {
    const row = statuses.get(Number(guardian.guardian_user_id));
    const expired = row?.enrollment_status === 'pending' && new Date(row.invitation_expires_at).getTime() <= Date.now();
    const attempts = [
      {at:row?.mail_at, address:row?.mail_address, status: row?.mail_redirect === 'true' && ['sent','delivered'].includes(row.mail_status) ? 'redirected' : row?.mail_status},
      {at:row?.attempt_at, address:row?.attempt_address, status:row?.attempt_status}
    ].filter(attempt=>attempt.at).sort((a,b)=>new Date(b.at)-new Date(a.at));
    return { ...guardian, invitation_receipt:attempts[0] || null, password_setup_complete: Number(row?.password_setup_complete) === 1, enrollment_status: expired ? 'expired' : row?.enrollment_status || null, invitation_id: row?.invitation_id || null };
  });
}
