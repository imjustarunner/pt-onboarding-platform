import { configuredReminderNumberId } from './sharedCareNumber.service.js';
import { parseSmsThreadKey } from '../utils/smsThreadIdentity.js';
import PhoneNumber from '../models/PhoneNumber.model.js';
import { assignedSmsConversationSql } from '../utils/assignedSmsAccessSql.js';
import pool from '../config/database.js';
import User from '../models/User.model.js';
import { groupKeyForIdentity, canAccessDepartmentalGroup } from './departmentalGroupAccess.service.js';
import { individualMailboxSql, inferredMailboxOwnerSql, privateMailboxVisibilitySql } from './privateMailboxPolicy.js';
import { resolveCommunicationResourcePrincipal } from './communicationResourcePrincipal.service.js';
import { runWithAgencyAccess } from '../utils/agencyAccessContext.js';
import { departmentalGroupKeysForUser } from './departmentalGroupPolicy.js';
import { isCommunicationReviewerRole } from '../utils/communicationReviewerPolicy.js';

async function authorizeConversation(user, conversationId, options) {
  const id = Number(conversationId);
  if (!Number.isSafeInteger(id) || id <= 0) throw Object.assign(new Error('Conversation not found'), { status: 404 });
  const [rows] = await pool.execute(
    `SELECT c.*, CASE WHEN ${individualMailboxSql('i')} THEN 'personal' ELSE i.kind END AS inbox_kind,
      COALESCE(i.owner_user_id,${inferredMailboxOwnerSql('i')}) AS inbox_owner_user_id,
      i.identity_key AS inbox_identity_key,i.from_email AS inbox_from_email,
      EXISTS (SELECT 1 FROM communication_routing_assignments routing
        WHERE routing.conversation_id=c.id AND routing.agency_id=c.agency_id AND routing.needs_review=1) AS routing_review_required
     FROM communication_conversations c LEFT JOIN communication_inboxes i ON i.id = c.inbox_id
     WHERE c.id = ? AND ${privateMailboxVisibilitySql(user?.id, 'i')} LIMIT 1`, [id]
  );
  const c = rows[0];
  const uid = Number(user?.id);
  if (!c || !uid) throw Object.assign(new Error('Conversation not found'), { status: 404 });
  if (c.inbox_kind === 'personal' && Number(c.inbox_owner_user_id) !== uid) {
    throw Object.assign(new Error('Conversation not found'), { status: 404 });
  }
  const resolved = await resolveCommunicationResourcePrincipal(user, c.agency_id, options);
  const role = String(resolved.principal.role || '').toLowerCase();
  if ((Number(c.is_unknown_sender) === 1 || Number(c.routing_review_required) === 1) && !isCommunicationReviewerRole(role)) {
    throw Object.assign(new Error('Conversation not found'), { status: 404 });
  }
  const allowed = () => ({ conversation: c, ...resolved });
  const groupKey = groupKeyForIdentity({ kind: c.inbox_kind, identity_key: c.inbox_identity_key,
    from_email: c.inbox_from_email, owner_user_id: c.inbox_owner_user_id });
  if (groupKey) {
    if (user.demoMode === true) {
      // Intersect a simulated role/flag ceiling with the real current department
      // grant below. These eligibility values only evaluate the ceiling; they
      // never substitute for canAccessDepartmentalGroup's current membership.
      const demoKeys = departmentalGroupKeysForUser({ ...resolved.principal,
        agency_role: role, is_active: 1, is_archived: 0, is_demo: 0,
        is_assistant_account: 0, membership_active: 1, status: 'ACTIVE' });
      if (!demoKeys.includes(groupKey)) throw Object.assign(new Error('Conversation not found'), { status: 404 });
    }
    if (await canAccessDepartmentalGroup({ agencyId: c.agency_id, userId: uid, groupKey })) return allowed();
    throw Object.assign(new Error('Conversation not found'), { status: 404 });
  }
  if (role === 'super_admin') return allowed();
  const agencies = await User.getAgencies(uid);
  if (!(agencies || []).some((a) => Number(a.id) === Number(c.agency_id))) {
    throw Object.assign(new Error('Conversation not found'), { status: 404 });
  }
  if (c.channel === 'sms') {
    const reminderId = await configuredReminderNumberId(c.agency_id);
    if (reminderId && parseSmsThreadKey(c.external_thread_id)?.fromNumber === (await PhoneNumber.findById(reminderId))?.phone_number) {
      if (['admin', 'support', 'clinical_practice_assistant'].includes(role)) return allowed();
      throw Object.assign(new Error('Conversation not found'), { status: 404 });
    }
  }
  if(['shared','support'].includes(c.inbox_kind) && !c.inbox_owner_user_id){
    const [[group]]=await pool.execute(`SELECT 1 FROM managed_workspace_groups g JOIN chat_thread_participants p ON p.thread_id=g.chat_thread_id AND p.user_id=?
      WHERE g.agency_id=? AND CONVERT(LOWER(TRIM(g.email)) USING utf8mb4) COLLATE utf8mb4_unicode_ci=CONVERT(LOWER(TRIM(?)) USING utf8mb4) COLLATE utf8mb4_unicode_ci LIMIT 1`,[uid,c.agency_id,c.inbox_from_email || '']);
    if(group)return allowed();
  }
  const ownsInbox = c.inbox_kind === 'personal' && Number(c.inbox_owner_user_id) === uid;
  if (c.inbox_kind === 'personal' && !ownsInbox) throw Object.assign(new Error('Conversation not found'), { status: 404 });
  if (ownsInbox || Number(c.owner_user_id) === uid || ['admin', 'support'].includes(role)) return allowed();
  if (c.channel === 'sms') {
    const [assigned] = await pool.execute(`SELECT c.id FROM communication_conversations c
      WHERE c.id = ? AND ${assignedSmsConversationSql} LIMIT 1`, [id, uid, uid, uid]);
    if (assigned.length) return allowed();
  }
  if (c.channel === 'sms' && String(c.external_thread_id || '').startsWith('sms:v2:')) {
    const [sms] = await pool.execute(`SELECT id FROM message_logs WHERE agency_id = ? AND sms_thread_key = ?
      AND (user_id = ? OR assigned_user_id = ? OR number_id IN (SELECT number_id FROM twilio_number_assignments WHERE user_id = ? AND is_active = 1 AND sms_access_enabled = 1)) LIMIT 1`, [c.agency_id, c.external_thread_id, uid, uid, uid]);
    if (sms.length) return allowed();
  }
  const [authored] = await pool.execute('SELECT id FROM communication_messages WHERE conversation_id = ? AND author_user_id = ? LIMIT 1', [id, uid]);
  if (authored.length) return allowed();
  throw Object.assign(new Error('Conversation not found'), { status: 404 });
}

export async function requireConversationAccess(user, conversationId, options = {}) {
  return (await authorizeConversation(user, conversationId, options)).conversation;
}

export async function resolveInboundSmsNotification(user, notificationId) {
  const id = Number(notificationId);
  const unavailable = () => Object.assign(new Error('This text conversation is unavailable to your account.'), { status: 404 });
  if (!Number.isSafeInteger(id) || id < 1) throw unavailable();
  const [[source]] = await pool.execute(`
    SELECT ml.agency_id, ml.sms_thread_key
    FROM notifications n
    JOIN message_logs ml ON ml.id=n.related_entity_id AND ml.agency_id=n.agency_id
    WHERE n.id=? AND n.user_id=? AND n.related_entity_type='message_log'
      AND n.type IN ('inbound_client_message','support_safety_net_alert')
      AND ml.direction='INBOUND' AND ml.sms_thread_key IS NOT NULL`, [id, user.id]);
  if (!source) throw unavailable();
  const [{ default: Conversations }, { syncSmsThreads }] = await Promise.all([
    import('../models/CommunicationConversation.model.js'), import('./channelInboxAdapter.service.js')
  ]);
  let thread = await Conversations.findByExternalThreadId(source.agency_id, source.sms_thread_key);
  if (!thread) {
    await syncSmsThreads({ agencyId: source.agency_id, threadKey: source.sms_thread_key, limit: 1 });
    thread = await Conversations.findByExternalThreadId(source.agency_id, source.sms_thread_key);
  }
  if (!thread) throw unavailable();
  return requireConversationAccess(user, thread.id);
}

export async function conversationAccessMiddleware(req, res, next) {
  try {
    const { conversation, principal, access } = await authorizeConversation(req.user, req.params.id, {});
    req.communicationConversation = conversation;
    req.user = principal;
    // Downstream commands and User.findById callers must use this same resource
    // scope rather than recovering the role of the browser's selected company.
    return runWithAgencyAccess(conversation.agency_id, next, { userId: principal.id, access, enforceRole: true });
  } catch (e) {
    if (e.status) return res.status(e.status).json({ error: { message: e.message } });
    next(e);
  }
}
