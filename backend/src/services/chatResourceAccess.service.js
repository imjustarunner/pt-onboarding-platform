import { createChatCollectionAccess } from './chatCurrentAccessPolicy.js';
import pool from '../config/database.js';
import User from '../models/User.model.js';
import { isInactiveStaffAccount } from '../utils/staffEligibility.js';
import { isAssistantIdentity } from '../utils/assistantBoundaryPolicy.js';
import { readAgencyAccess } from './agencyAccessProfiles.service.js';
import { refreshClientSecureAccess } from './clientSecureConversation.service.js';
import { assertCompanyEventConversationMember } from './companyEventConversation.service.js';
import { linkedInternalOrganizationSql, requireMobileThreadMembership } from './mobile/conversa.service.js';
import { hasUsableCommunicationAgencyGrant } from '../utils/communicationAgencyGrant.js';

const denied = () => Object.assign(new Error('Access denied to this conversation.'), { status: 403 });
const validId = value => Number.isSafeInteger(Number(value)) && Number(value) > 0;

export async function requireCurrentChatAgencyAccess(reqUser, agencyId, organizationId = null) {
  const uid = Number(reqUser?.id), aid = Number(agencyId);
  if (!validId(uid) || !validId(aid) || isAssistantIdentity(reqUser)) throw denied();
  const current = await User.findById(uid, { raw: true });
  if (!current || isInactiveStaffAccount(current) || isAssistantIdentity(current)) throw denied();
  if (reqUser.role === 'super_admin' && current.role === 'super_admin' && reqUser.demoMode !== true) return true;

  const [direct] = await pool.execute(`SELECT 1 FROM user_agencies ua
    JOIN agencies a ON a.id=ua.agency_id AND a.is_active=1 AND COALESCE(a.is_archived,0)=0
    WHERE ua.user_id=? AND ua.agency_id=? AND COALESCE(ua.is_active,1)=1 LIMIT 1`, [uid, aid]);
  if (direct.length) return true;

  // Preserve deliberate company access without an employment membership. This
  // reads current grants rather than using User.getAgencies' membership cache.
  const access = await readAgencyAccess(uid, aid);
  if (hasUsableCommunicationAgencyGrant(access)) return true;
  if (validId(organizationId)) {
    // A school membership applies only to the school's current parent agency.
    // Reuse the same active-affiliation policy as the existing mobile reader.
    const [linked] = await pool.execute(`SELECT 1 FROM
      (SELECT ? AS agency_id, ? AS organization_id, 'internal' AS message_channel, NULL AS client_id) t
      JOIN agencies parent_agency ON parent_agency.id=t.agency_id
        AND parent_agency.is_active=1 AND COALESCE(parent_agency.is_archived,0)=0
      WHERE ${linkedInternalOrganizationSql(String(uid))} LIMIT 1`, [aid, Number(organizationId)]);
    if (linked.length) return true;
  }
  throw denied();
}

export async function requireCurrentChatThreadAccess(userId, threadId, { requireActiveAgency = false, collectionRead = false } = {}) {
  if (!validId(userId) || !validId(threadId)) throw denied();
  // These existing policies revalidate immutable family audiences, dependent
  // portal access and deliberately shared company-event invitations.
  if (collectionRead) await refreshClientSecureAccess(threadId, userId, { pruneParticipants: false });
  else await refreshClientSecureAccess(threadId, userId);
  if (await assertCompanyEventConversationMember({ threadId, userId })) return true;
  if (requireActiveAgency) return requireMobileThreadMembership(userId, threadId);

  const [[thread]] = await pool.execute(`SELECT t.thread_type, t.message_channel, t.client_id
    FROM chat_thread_participants p JOIN chat_threads t ON t.id=p.thread_id
    WHERE p.thread_id=? AND p.user_id=? LIMIT 1`, [threadId, userId]);
  if (!thread) throw denied();
  // Secure/family and specialized event types retain their own access policy.
  // Ordinary desktop chats now require the same current company/linked-school
  // grant as mobile; an old participant row alone cannot preserve access.
  const ordinary = ['direct', 'group', 'channel'].includes(String(thread.thread_type || 'direct'))
    && !thread.client_id && thread.message_channel !== 'secure';
  if (ordinary) return requireMobileThreadMembership(userId, threadId);
  return true;
}

// Query-time guard used by collection consumers. The reader above remains
// the authority for specialized and historical conversation access.
const prepareCurrentChatCollectionAccess = createChatCollectionAccess({
  db: pool,
  readAccess: (userId, agencyId) => readAgencyAccess(userId, agencyId),
  requireSpecialAccess: (uid, id, opts) => requireCurrentChatThreadAccess(uid, id, { ...opts, collectionRead: true }),
  batchLegacyProviders: true
});
export async function currentChatCollectionFilterSql(userId, alias = 't', options = {}) {
  return (await prepareCurrentChatCollectionAccess(userId, options))(alias);
}
