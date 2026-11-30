import pool from '../config/database.js';

const recipients = ticket => [...new Set((String(typeof ticket.source_email_recipients === 'object'
  ? JSON.stringify(ticket.source_email_recipients) : ticket.source_email_recipients || '').toLowerCase()
  .match(/[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9.-]+\.[a-z]{2,}/g) || []))];

export async function isActivePlatformSupportUser(userId, db = pool) {
  if (!Number.isSafeInteger(Number(userId)) || Number(userId) < 1) return false;
  const [[user]] = await db.execute(`SELECT u.id FROM users u WHERE u.id=? AND u.has_platform_support=1
    AND u.is_active=1 AND COALESCE(u.is_archived,0)=0 AND COALESCE(u.is_assistant_account,0)=0 AND COALESCE(u.is_demo,0)=0
    AND UPPER(COALESCE(u.status,'')) IN ('ACTIVE','ACTIVE_EMPLOYEE','COMPLETED')`, [userId]);
  return !!user;
}

// Only an explicitly configured support route shares a conversation with the
// platform team. Gmail membership alone never confers application/data access.
export async function isSharedPlatformSupportTicket(ticket, db = pool) {
  if (ticket?.target_scope !== 'platform' || ticket.source_channel !== 'email'
    || !['general','support'].includes(String(ticket.topic || 'general').toLowerCase())) return false;
  const addresses=recipients(ticket);
  if (!addresses.length) return false;
  const [routes]=await db.execute(`SELECT r.id FROM email_inbound_routes r
    JOIN email_sender_identities e ON e.id=r.sender_identity_id AND e.agency_id=?
    WHERE r.is_active=1 AND e.is_active=1 AND e.identity_key='support' AND r.target_scope='platform'
      AND LOWER(r.email_address) IN (${addresses.map(()=>'?').join(',')}) LIMIT 1`, [ticket.agency_id,...addresses]);
  return routes.length === 1;
}

export async function canWorkSharedPlatformSupportTicket({ticket,userId,db=pool}) {
  return await isSharedPlatformSupportTicket(ticket,db) && await isActivePlatformSupportUser(userId,db);
}

export function sharedPlatformSupportVisibilitySql(alias='t') {
  if (!/^[a-z][a-z0-9_]*$/i.test(alias)) throw new Error('Invalid ticket alias');
  return `(${alias}.target_scope='platform' AND ${alias}.source_channel='email'
    AND LOWER(COALESCE(${alias}.topic,'general')) IN ('general','support')
    AND EXISTS (SELECT 1 FROM email_inbound_routes sr JOIN email_sender_identities se ON se.id=sr.sender_identity_id
      WHERE sr.is_active=1 AND se.is_active=1 AND sr.target_scope='platform'
        AND se.identity_key='support' AND se.agency_id=${alias}.agency_id
        AND LOWER(COALESCE(${alias}.source_email_recipients,'')) LIKE CONCAT('%"',LOWER(sr.email_address),'"%')))`;
}

export function inboundSupportTargetScope(route, requestedScope) {
  return route?.inbound_target_scope === 'platform' && requestedScope === 'platform' ? 'platform' : 'tenant';
}
