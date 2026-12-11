import pool from '../config/database.js';
import { portalPasswordSetupStatus } from '../utils/portalAccountCredentials.js';
import { guardianServiceRestrictions } from '../utils/guardianServiceRestrictions.js';
import { assertEnrollmentAgencyMembership } from './enrollmentAgencyAccess.service.js';
const fail=(status,message)=>Object.assign(new Error(message),{status});
export const canViewPortalAs=actor=>['admin','support','super_admin'].includes(actor?.role);
export function createPortalViewAs({db=pool,assertMembership=assertEnrollmentAgencyMembership}={}) {
  async function clientAccess({actor,agencyId,clientId}) {
    if(!canViewPortalAs(actor))throw fail(403,'Portal View as is limited to admin, support, and superadmin.');
    if(![agencyId,clientId].every(id=>Number.isSafeInteger(Number(id))&&Number(id)>0))throw fail(400,'Choose a practice and client.');
    await assertMembership(actor,Number(agencyId));
    const [[client]]=await db.execute('SELECT id,agency_id,full_name,initials FROM clients WHERE id=? AND agency_id=?',[Number(clientId),Number(agencyId)]);
    if(!client)throw fail(404,'Client unavailable in this practice.');
    return client;
  }
  async function accounts(context) {
    const client=await clientAccess(context);
    const [accounts]=await db.execute(`SELECT u.id,u.first_name,u.last_name,u.role,u.is_active,u.is_archived,u.status,
      cg.relationship_type,cg.relationship_title,cg.access_enabled,cg.permissions_json,u.terminated_at,
      (u.status_expires_at IS NOT NULL AND u.status_expires_at<=UTC_TIMESTAMP()) AS statusExpired,
      (NULLIF(u.password_hash,'') IS NOT NULL AND NULLIF(u.temporary_password_hash,'') IS NULL) AS hasEstablishedPassword,
      (NULLIF(u.temporary_password_hash,'') IS NOT NULL) AS hasTemporaryPassword,
      u.temporary_password_expires_at AS temporaryPasswordExpiresAt,
      (NULLIF(u.passwordless_token,'') IS NOT NULL AND u.passwordless_token_purpose IN ('setup','reset')) AS hasPasswordSetupLink,
      u.passwordless_token_expires_at AS passwordSetupLinkExpiresAt,
      i.id AS invitationId, i.status AS enrollmentStatus, i.expires_at AS invitationExpiresAt,
      d.delivery_status AS invitationDeliveryStatus, d.failure_kind AS invitationFailureKind, d.id AS invitationAttemptId, d.created_at AS invitationSentAt,
      (SELECT MAX(created_at) FROM user_activity_log WHERE user_id=u.id AND agency_id=? AND action_type='login') AS lastLogin,
      (SELECT ip_address FROM user_activity_log WHERE user_id=u.id AND agency_id=? AND action_type='login' ORDER BY created_at DESC,id DESC LIMIT 1) AS lastLoginIp,
      (SELECT MAX(created_at) FROM user_activity_log WHERE user_id=u.id AND agency_id=?) AS lastActivity
      FROM client_guardians cg JOIN users u ON u.id=cg.guardian_user_id
      LEFT JOIN co_guardian_invites i ON i.id=(SELECT MAX(ci.id) FROM co_guardian_invites ci
        JOIN co_guardian_invite_clients ic ON ic.invite_id=ci.id
        WHERE ic.client_id=cg.client_id AND ci.agency_id=? AND (ci.accepted_user_id=u.id OR LOWER(TRIM(ci.invited_email)) COLLATE utf8mb4_unicode_ci=LOWER(TRIM(u.email)) COLLATE utf8mb4_unicode_ci))
      LEFT JOIN co_guardian_invite_deliveries d ON d.id=(SELECT MAX(cd.id) FROM co_guardian_invite_deliveries cd WHERE cd.invite_id=i.id)
      WHERE cg.client_id=? AND u.role IN ('client','client_guardian') ORDER BY cg.relationship_type='self' DESC,u.first_name,u.last_name,u.id`,[Number(context.agencyId),Number(context.agencyId),Number(context.agencyId),Number(context.agencyId),client.id]);
    return { client, accounts: accounts.map(row => {
      const permissions = typeof row.permissions_json === 'string' ? JSON.parse(row.permissions_json) : row.permissions_json || {};
      const restriction = guardianServiceRestrictions(row);
      const available = Number(row.access_enabled) === 1 && Number(row.is_active) === 1
        && !Number(row.is_archived) && !row.terminated_at && !Number(row.statusExpired)
        && !['ARCHIVED','SUSPENDED','TERMINATED','TERMINATED_PENDING','INACTIVE','INACTIVE_EMPLOYEE'].includes(String(row.status).toUpperCase())
        && !permissions.noView && !permissions.noViewOtherGuardian && !permissions.relationshipRevoked
        && !permissions.revoked && !permissions.pendingGuardianVerification
        && (!restriction || restriction.agencyIds.includes(Number(context.agencyId)));
      return {
        id:row.id, passwordSetupStatus:portalPasswordSetupStatus(row), invitationId:row.invitationId||null,
        enrollmentStatus:row.enrollmentStatus==='pending'&&new Date(row.invitationExpiresAt).getTime()<=Date.now()?'expired':row.enrollmentStatus||null,
        invitationDeliveryStatus:row.invitationId?(row.invitationDeliveryStatus||'unknown'):null, invitationSentAt:row.invitationSentAt||null,
        invitationFailureKind:row.invitationFailureKind||null, invitationAttemptId:row.invitationAttemptId||null,
        lastLogin:row.lastLogin, lastLoginIp:row.lastLoginIp||null, lastActivity:row.lastActivity,
        name:[row.first_name,row.last_name].filter(Boolean).join(' '),role:row.role, relationshipType:row.relationship_type,
        relationship:row.relationship_type==='self'?'Client':row.relationship_title||'Parent / guardian', available
      };
    }) };
  }
  async function target(context) {
    const result=await accounts(context),account=result.accounts.find(a=>Number(a.id)===Number(context.userId));
    if(!account?.available)throw fail(403,'This account does not have active portal access for this client.');
    return {...result,account,user:{id:Number(account.id),role:account.role,agencyId:Number(context.agencyId)}};
  }
  async function activity(context) {
    const {account}=await target(context);
    const [[summary]]=await db.execute(`SELECT MAX(CASE WHEN action_type='login' THEN created_at END) AS lastLogin,
      MAX(created_at) AS lastActivity FROM user_activity_log WHERE user_id=? AND agency_id=?`,[account.id,context.agencyId]);
    const [accountEvents]=await db.execute(`SELECT id,action_type AS action,created_at AS occurredAt,ip_address AS ipAddress
      FROM user_activity_log WHERE user_id=? AND agency_id=? ORDER BY created_at DESC,id DESC LIMIT 100`,[account.id,context.agencyId]);
    const [portalEvents]=await db.execute(`SELECT id,action,occurred_at AS occurredAt,client_ip AS ipAddress,route,method
      FROM security_evidence WHERE user_id=? AND phase='completed' AND outcome IN ('succeeded','issued','response_sent')
      AND action<>'login' AND (route LIKE '/api/guardian-portal/%' OR route LIKE '/api/family-billing/%' OR route LIKE '/api/clients/%')
      ORDER BY occurred_at DESC,id DESC LIMIT 100`,[account.id]);
    const events=[...accountEvents.map(event=>({...event,source:'account'})),...portalEvents.map(event=>({...event,source:'portal'}))]
      .sort((a,b)=>new Date(b.occurredAt)-new Date(a.occurredAt)||Number(b.id)-Number(a.id)).slice(0,100);
    return {account,...summary,events};
  }
  return {clientAccess,accounts,target,activity};
}
export const portalViewAs=createPortalViewAs();
