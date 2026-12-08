import { planUnreadBatchScope } from './conversaUnreadBatchScope.js';
import { visibleSmsReadPosition } from './conversaSmsReadState.service.js';
import { captureReadEpoch } from './conversaReadEpoch.service.js';
import { visibleCommunicationReadPosition } from './conversaReadState.service.js';
import { isCommunicationReviewerRole } from '../utils/communicationReviewerPolicy.js';
import { displayedEmailWorkActivity, EMAIL_WORK_STATUSES } from './emailWorkPolicy.js';
import { captureNativeEmailWork, applyNativeEmailWorkCompletion } from './emailWorkCompletion.service.js';
import { changeEmailWork } from './emailWork.service.js';
import { departmentalGroupKeysForUser } from './departmentalGroupPolicy.js';
import { describeSmsConversations } from './smsConversationPresentation.service.js';
import {groupEmailIdentity} from './groupEmailIdentity.js';
import { publicUploadsUrlFromStoredPath } from '../utils/uploads.js';
import { plainEmailHtml } from '../utils/emailReplyContent.js';
import { communicationPrintDocument } from './communicationPrint.service.js';
import { resolveEmailClientFiling, linkConversationClients } from './clientConversationRecord.service.js';
import { planEmailDelivery, recordEmailDeliveryChoice } from './emailDeliveryChoice.service.js';
import { resolveEmailSendMailbox } from './emailSendMailbox.service.js';
import { persistOutboundAttachments, loadOutboundAttachments } from './communicationAttachments.service.js';
import { emailReplyHeaders } from '../utils/emailThreading.js';
import CommunicationConversation from '../models/CommunicationConversation.model.js';
import CommunicationInbox from '../models/CommunicationInbox.model.js';
import pool, * as dbModule from '../config/database.js';
import { sendEmailFromIdentity } from './unifiedEmail/unifiedEmailSender.service.js';
import {
  buildConversationContext,
  syncEmailTicketsToInbox
} from './ticketEmailInboxAdapter.service.js';
import {
  syncSmsAndCallsToInbox,
  hydrateChannelMessages
} from './channelInboxAdapter.service.js';
import { computeResponseTimeMetrics } from './unifiedInboxAi.service.js';
import { sendClinicalSms, parseSmsConversationTarget } from './clinicalSmsSend.service.js';
import { resolveSchedulePresetAt } from './availabilityWindow.service.js';
import { DEFAULT_SCHEDULE_TZ } from '../utils/zonedWallTime.util.js';
import { sendSupportTicketEmailReply } from './supportTicketEmail.service.js';
import { encryptSupportEmailText } from './supportEmailEncryption.js';
import { supportEmailError } from './supportTicketEmailPolicy.js';
import { groupKeyForIdentity, listUserDepartmentalGroupKeys, listUserDepartmentalGroupKeysBatch } from './departmentalGroupAccess.service.js';
import { INBOX_REVIEW_CATEGORIES } from './messageInboxPolicy.js';
import { markSupportTicketReadOrdered } from './supportTicketRead.service.js';
import { resolveConversationEmailTicket } from './conversationTicketAssociation.service.js';
import { assertConversaIntentScope } from './conversaSendIntent.service.js';

const INBOX_ENSURE_TTL_MS =
  process.env.NODE_ENV === 'test' ? 0 : Number(process.env.UNIFIED_INBOX_ENSURE_TTL_MS || 60000);
const _ensuredInboxesAt = new Map(); // agencyId -> expiresAt
if (INBOX_ENSURE_TTL_MS > 0 && typeof dbModule.onTableWrite === 'function') {
  for (const table of ['email_sender_identities', 'communication_inboxes', 'agencies']) {
    dbModule.onTableWrite(table, () => _ensuredInboxesAt.clear());
  }
}

export async function loadGroupEmailInboxScope({ agencyId, userId, viewer = null, preloadedInboxes = null } = {}) {
  const sharedInboxesPromise = Array.isArray(preloadedInboxes)
    ? Promise.resolve(preloadedInboxes.filter((r) => r?.kind === 'shared'))
    : (typeof CommunicationInbox.listSharedForGroupScope === 'function'
        ? CommunicationInbox.listSharedForGroupScope({ agencyId })
        : CommunicationInbox.listForAgency({ agencyId }));
  const [inboxes, keys, [managedGroups], [memberGroups]] = await Promise.all([
    sharedInboxesPromise, listUserDepartmentalGroupKeys({ agencyId, userId }),
    pool.execute('SELECT * FROM managed_workspace_groups WHERE agency_id=?',[agencyId]),
    pool.execute('SELECT g.* FROM managed_workspace_groups g JOIN chat_thread_participants p ON p.thread_id=g.chat_thread_id AND p.user_id=? WHERE g.agency_id=?',[userId,agencyId])
  ]);
  const permittedKeys = viewer?.demoMode === true ? keys.filter(key => departmentalGroupKeysForUser({ ...viewer,
    agency_role: viewer.role, is_active: 1, is_archived: 0, is_demo: 0, is_assistant_account: 0, membership_active: 1, status: 'ACTIVE' }).includes(key)) : keys;
  const groups = inboxes.filter(inbox=>groupEmailIdentity(inbox,managedGroups));
  return { groups, managedGroups, schoolGroupInboxIds: groups.filter(i => ['schools','school_groups'].includes(groupKeyForIdentity(i)) || groupEmailIdentity(i,managedGroups)?.groupKey === 'school_groups').map(i => Number(i.id)), groupInboxIds: groups.map((i) => Number(i.id)),
    allowedGroupInboxIds: groups.filter(i=>{const key=groupKeyForIdentity(i);return key?permittedKeys.includes(key):!!groupEmailIdentity(i,memberGroups);}).map(i=>Number(i.id)) };
}

export async function loadGroupEmailInboxScopeBatch({ agencyIds = [], userId, viewerByAgency = new Map(), accessByAgency = null, includeGlobal = true } = {}) {
  const ids = [...new Set((agencyIds || []).map(Number).filter(n => Number.isSafeInteger(n) && n > 0))].sort((a, b) => a - b);
  if (!ids.length) return { groupInboxIds: [], allowedGroupInboxIds: [], schoolGroupInboxIds: [] };
  const placeholders = ids.map(() => '?').join(',');
  const [inboxes, keysByAgency, [managedGroups], [memberGroups]] = await Promise.all([
    CommunicationInbox.listSharedForGroupScopeBatch({ agencyIds: ids }),
    listUserDepartmentalGroupKeysBatch({ agencyIds: ids, userId, accessByAgency }),
    pool.execute(`SELECT * FROM managed_workspace_groups WHERE agency_id IN (${placeholders})`, ids),
    pool.execute(`SELECT g.* FROM managed_workspace_groups g JOIN chat_thread_participants p ON p.thread_id=g.chat_thread_id AND p.user_id=? WHERE g.agency_id IN (${placeholders})`, [userId, ...ids])
  ]);
  const managedByAgency = new Map();
  for (const row of managedGroups || []) {
    const aid = Number(row.agency_id);
    if (!managedByAgency.has(aid)) managedByAgency.set(aid, []);
    managedByAgency.get(aid).push(row);
  }
  const memberByAgency = new Map();
  for (const row of memberGroups || []) {
    const aid = Number(row.agency_id);
    if (!memberByAgency.has(aid)) memberByAgency.set(aid, []);
    memberByAgency.get(aid).push(row);
  }
  const firstAgencyId = ids[0];
  const groupInboxIds = new Set();
  const allowedGroupInboxIds = new Set();
  const schoolGroupInboxIds = new Set();
  for (const aid of ids) {
    const agencyManaged = managedByAgency.get(aid) || [];
    const agencyMember = memberByAgency.get(aid) || [];
    const viewer = viewerByAgency instanceof Map ? viewerByAgency.get(aid) : null;
    const keys = keysByAgency.get(aid) || [];
    const permittedKeys = viewer?.demoMode === true
      ? keys.filter(key => departmentalGroupKeysForUser({
          ...viewer, agency_role: viewer.role, is_active: 1, is_archived: 0, is_demo: 0,
          is_assistant_account: 0, membership_active: 1, status: 'ACTIVE'
        }).includes(key))
      : keys;
    const agencyInboxes = inboxes.filter(inbox => inbox.agency_id == null ? (includeGlobal && aid === firstAgencyId) : Number(inbox.agency_id) === aid);
    for (const inbox of agencyInboxes) {
      const identity = groupEmailIdentity(inbox, agencyManaged);
      if (!identity) continue;
      const inboxId = Number(inbox.id);
      groupInboxIds.add(inboxId);
      const key = groupKeyForIdentity(inbox);
      if (['schools', 'school_groups'].includes(key) || identity?.groupKey === 'school_groups') {
        schoolGroupInboxIds.add(inboxId);
      }
      if (key ? permittedKeys.includes(key) : !!groupEmailIdentity(inbox, agencyMember)) {
        allowedGroupInboxIds.add(inboxId);
      }
    }
  }
  return {
    groupInboxIds: [...groupInboxIds],
    allowedGroupInboxIds: [...allowedGroupInboxIds],
    schoolGroupInboxIds: [...schoolGroupInboxIds]
  };
}

export function withGroupEmailMetadata(conversation, userId, managedGroups=[]) {
  const identity=groupEmailIdentity({id:conversation.inbox_id,agency_id:conversation.agency_id,identity_key:conversation.inbox_identity_key,kind:conversation.inbox_kind,owner_user_id:conversation.inbox_owner_user_id,from_email:conversation.inbox_from_email,display_name:conversation.inbox_display_name},managedGroups);
  const emailTicket = !!conversation.support_ticket_id
    && (conversation.channel !== 'email' || conversation.ticket_relationship !== 'related_followup');
  const key = identity?.ticketed && emailTicket ? identity.groupKey : null;
  return { ...conversation, group_key: identity?.groupKey || null, group_name:identity?.groupName || null, is_group_email: !!identity, is_ticketed_group: !!key,
    ticket_replied: emailTicket && conversation.last_message_direction === 'outbound',
    can_claim_ticket: !!key && !conversation.ticket_claimed_by_user_id
      && !['closed','resolved','done'].includes(conversation.ticket_status),
    is_ticket_claimant: emailTicket && !!conversation.ticket_claimed_by_user_id && Number(conversation.ticket_claimed_by_user_id) === Number(userId) };
}

// School branding is read after the normal mailbox access checks and only for
// material already filed in an authorized shared Schools mailbox.
async function addSchoolGroupIdentity(conversations) {
  const ids = conversations.filter(row => row.is_group_email && row.group_key === 'schools').map(row => row.id);
  if (!ids.length) return conversations;
  const [rows] = await pool.execute(`
    SELECT l.conversation_id, school.name, sp.itsco_email, school.logo_url, school.logo_path, icon.file_path AS icon_path
    FROM communication_links l
    JOIN communication_conversations c ON c.id=l.conversation_id
    JOIN agencies school ON school.id=l.entity_id AND school.organization_type='school'
      AND school.is_active=1 AND COALESCE(school.is_archived,0)=0
    LEFT JOIN school_profiles sp ON sp.school_organization_id=school.id
    LEFT JOIN icons icon ON icon.id=school.icon_id
    WHERE l.entity_type='school' AND l.conversation_id IN (${ids.map(() => '?').join(',')})
      AND (
        EXISTS (SELECT 1 FROM organization_affiliations oa WHERE oa.organization_id=school.id AND oa.agency_id=c.agency_id AND oa.is_active=1)
        OR EXISTS (SELECT 1 FROM agency_schools a WHERE a.school_organization_id=school.id AND a.agency_id=c.agency_id AND a.is_active=1)
      )`, ids);
  const byId = new Map();
  for (const row of rows) {
    const id = Number(row.conversation_id);
    byId.set(id, byId.has(id) ? null : row);
  }
  return conversations.map(conversation => {
    const school = byId.get(Number(conversation.id));
    if (!school) return conversation;
    return { ...conversation, group_key: 'school_groups', group_name: school.name,
      school_group_email: school.itsco_email,
      school_group_logo_url: publicUploadsUrlFromStoredPath(school.icon_path || school.logo_path || school.logo_url) };
  });
}

const UNDO_WINDOW_MS = 20 * 1000;
const MAX_UNDO_DELAY_MS = 10 * 60 * 1000;

function assertOutboundEmailDelivered(sendResult) {
  if (!sendResult?.blocked && !sendResult?.skipped && !sendResult?.pendingApproval && !sendResult?.queued && sendResult?.id) return sendResult;
  const reason = String(sendResult?.reason || '');
  const err = new Error(
    sendResult?.pendingApproval
      ? 'Email is awaiting approval and has not been delivered.'
      : reason === 'missing_sender_alias_blocked'
      ? 'Email was not sent. This tenant needs a real From alias (sending as ai@plottwistco.com is blocked).'
      : reason.includes('opt')
        ? 'Email was not sent. This recipient has opted out of email.'
        : 'Email was not sent.'
  );
  err.status = 400;
  throw err;
}

function dedupeAddressList(list, exclude = null) {
  const seen = exclude instanceof Set ? new Set(exclude) : new Set();
  const out = [];
  for (const item of Array.isArray(list) ? list : []) {
    const email = String(item?.email || item || '')
      .trim()
      .toLowerCase();
    if (!email || !email.includes('@') || seen.has(email)) continue;
    seen.add(email);
    out.push(
      typeof item === 'object' && item
        ? { email: String(item.email || email).trim(), name: item.name || null }
        : { email: String(item).trim(), name: null }
    );
  }
  return out;
}

/** Default 20s; clamp 0…10 minutes. */
export function resolveUndoDelayMs(payload = {}) {
  if (payload.skipUndo === true) return 0;
  if (payload.undoDelayMs != null && payload.undoDelayMs !== '') {
    const n = Number(payload.undoDelayMs);
    if (!Number.isFinite(n) || n <= 0) return 0;
    return Math.min(Math.max(Math.round(n), 1000), MAX_UNDO_DELAY_MS);
  }
  if (payload.undoDelaySeconds != null && payload.undoDelaySeconds !== '') {
    const n = Number(payload.undoDelaySeconds);
    if (!Number.isFinite(n) || n <= 0) return 0;
    return Math.min(Math.max(Math.round(n * 1000), 1000), MAX_UNDO_DELAY_MS);
  }
  return UNDO_WINDOW_MS;
}

function snoozeUntilPreset(preset) {
  const d = new Date();
  const p = String(preset || '').toLowerCase();
  if (p === '1h' || p === 'one_hour') {
    d.setHours(d.getHours() + 1);
    return d;
  }
  if (p === 'later_today') {
    d.setHours(d.getHours() + 3);
    return d;
  }
  if (p === 'tomorrow') {
    d.setDate(d.getDate() + 1);
    d.setHours(9, 0, 0, 0);
    return d;
  }
  if (p === 'next_week') {
    d.setDate(d.getDate() + 7);
    d.setHours(9, 0, 0, 0);
    return d;
  }
  return null;
}

export async function listInboxes({ agencyId, userId, includeShared = true, viewer = null }) {
  const ensureKey = Number(agencyId) || 0;
  const now = Date.now();
  const cachedUntil = ensureKey > 0 ? (_ensuredInboxesAt.get(ensureKey) || 0) : 0;
  if (!(INBOX_ENSURE_TTL_MS > 0 && cachedUntil > now)) {
    await CommunicationInbox.ensureFromSenderIdentities(agencyId);
    try {
      const { ensureTenantMessageMailboxes } = await import('./tenantMessageMailboxes.service.js');
      await ensureTenantMessageMailboxes(agencyId);
      if (INBOX_ENSURE_TTL_MS > 0 && ensureKey > 0) {
        _ensuredInboxesAt.set(ensureKey, now + INBOX_ENSURE_TTL_MS);
      }
    } catch (e) {
      console.warn('[unifiedInbox] messages@ mailbox:', e?.message || e);
    }
  }
  const rows = await CommunicationInbox.listForAgency({ agencyId, userId, includeActivity: true });
  const groupScope = await loadGroupEmailInboxScope({ agencyId, userId, viewer, preloadedInboxes: rows });
  const groupIds=new Set(groupScope.groupInboxIds),allowedGroups=new Set(groupScope.allowedGroupInboxIds);
  const personal = rows.find((r) => r.kind === 'personal' && Number(r.owner_user_id) === Number(userId));
  const shared = rows.filter((r) => r.kind === 'shared' &&
    (groupIds.has(Number(r.id)) ? allowedGroups.has(Number(r.id)) : includeShared));
  const mapped = (r) => {
    const isPersonal = r.kind === 'personal';
    const groupIdentity=isPersonal?null:groupEmailIdentity(r,groupScope.managedGroups);
    const groupKey=groupIdentity?.groupKey || null;
    return {
      id: r.id,
      kind: r.kind,
      display_name: isPersonal ? 'App inbox' : r.display_name,
      from_email: r.from_email,
      identity_key: r.identity_key,
      sender_identity_id: r.sender_identity_id,
      reply_to: r.reply_to,
      signature_image_url: r.signature_image_url,
      owner_user_id: r.owner_user_id || null,
      has_communications: !!Number(r.has_communications),
      group_key: groupKey, group_name:groupIdentity?.groupName || null, is_group_email: !!groupIdentity, is_ticketed_group: !!groupIdentity?.ticketed,
      ticketing_access: !!groupKey,
      routing: isPersonal ? 'app_group_alias' : (groupKey ? 'ticketed_group' : r.kind === 'shared' ? 'shared_team' : null)
    };
  };
  return [
    {
      id: null,
      kind: 'virtual',
      display_name: includeShared ? 'All inboxes' : 'My conversations',
      from_email: null,
      identity_key: 'all_inboxes',
      routing: null
    },
    personal
      ? mapped(personal)
      : {
          id: 'my_inbox',
          kind: 'virtual',
          display_name: 'App inbox',
          from_email: null,
          identity_key: 'my_inbox',
          routing: 'app_group_alias'
        },
    { id: 'assigned', kind: 'virtual', display_name: 'All Assigned to Me', from_email: null, identity_key: 'assigned' },
    ...(shared.some(r => groupKeyForIdentity(r) === 'schools') ? [{ id: 'school_groups', kind: 'virtual', display_name: 'School groups', identity_key: 'school_groups' }] : []),
    ...(shared.some(r=>groupEmailIdentity(r,groupScope.managedGroups)) ? [{ id: 'group_email', kind: 'virtual', display_name: 'Group Email',
      identity_key: 'group_email', is_group_email: true, is_ticketed_group: true, ticketing_access: true }] : []),
    ...shared.map(mapped)
  ];
}

const inboxReconciliations = new Map();
function requestInboxReconciliation(agencyId, channel) {
  const key = Number(agencyId), previous = inboxReconciliations.get(key);
  if (previous?.running || Date.now() - (previous?.finishedAt || 0) < 60000) return;
  const state = { running: true, finishedAt: 0 };
  inboxReconciliations.set(key, state);
  void (async () => {
    try {
      await syncEmailTicketsToInbox({ agencyId: key, limit: 20 });
      if (['all', 'sms', 'call', 'voicemail'].includes(String(channel || 'all'))) {
        await syncSmsAndCallsToInbox({ agencyId: key, limit: 20 });
      }
    } catch (error) { console.warn('[unifiedInbox] background reconciliation:', error?.code || 'sync_failed'); }
    finally {
      state.running = false; state.finishedAt = Date.now();
      for (const [id, entry] of inboxReconciliations) if (!entry.running && Date.now() - entry.finishedAt > 300000) inboxReconciliations.delete(id);
    }
  })();
}

const SNOOZE_WAKE_TTL_MS =
  process.env.NODE_ENV === 'test' ? 0 : Number(process.env.UNIFIED_INBOX_SNOOZE_WAKE_TTL_MS || 15000);
const _lastSnoozeWakeAt = new Map();

export async function listConversations(opts) {
  const { agencyId, syncTickets = true, channel = null, userId = null, viewer = null } = opts;
  const wakeKey = agencyId != null ? Number(agencyId) : 'all';
  const now = Date.now();
  const shouldWake = SNOOZE_WAKE_TTL_MS <= 0 || (now - (_lastSnoozeWakeAt.get(wakeKey) || 0)) >= SNOOZE_WAKE_TTL_MS;
  const wakePromise = shouldWake
    ? (() => {
        if (SNOOZE_WAKE_TTL_MS > 0) _lastSnoozeWakeAt.set(wakeKey, now);
        return CommunicationConversation.wakeExpiredSnoozes({ agencyId, userId }).catch((e) => {
          console.warn('[unifiedInbox] wakeExpiredSnoozes:', e?.message || e);
        });
      })()
    : Promise.resolve();
  // Intake/reply handlers mirror their own changed ticket. Browsing must not
  // serialize every reader behind an agency-wide reconciliation.
  if (syncTickets && agencyId) requestInboxReconciliation(agencyId, channel);
  const [, scope] = await Promise.all([
    wakePromise,
    loadGroupEmailInboxScope({ agencyId, userId, viewer })
  ]);
  const rows = await CommunicationConversation.list({ ...opts, ...scope, canReviewUnknown: isCommunicationReviewerRole(viewer?.role) });
  const visible = rows.map(row => withGroupEmailMetadata(row, userId, scope.managedGroups));
  return describeSmsConversations(await addSchoolGroupIdentity(visible));
}

export async function getAttentionSummary({ agencyId, userId, scopeToUserId = null, includeResponseTime = true, viewer = null, ...filters } = {}) {
  if (filters.unreadOnly && agencyId != null && !filters.channel && !filters.inboxId) {
    const scopeWhere = filters.includeGlobal !== false ? '(agency_id = ? OR agency_id IS NULL)' : 'agency_id = ?';
    const [anyRows] = await pool.execute(
      `SELECT 1 FROM communication_conversations
       WHERE archived_at IS NULL
         AND COALESCE(is_spam, 0) = 0
         AND COALESCE(is_unknown_sender, 0) = 0
         AND (snoozed_until IS NULL OR snoozed_until <= NOW())
         AND ${scopeWhere}
       LIMIT 1`,
      [agencyId]
    );
    if (!anyRows?.length) {
      return { unread: 0, unreadByChannel: {} };
    }
  }
  // Do not re-sync tickets here — listConversations already syncs on load.
  const scope = await loadGroupEmailInboxScope({ agencyId, userId, viewer });
  const summary = await CommunicationConversation.attentionSummary({
    agencyId,
    userId,
    scopeToUserId, ...scope, ...filters, canReviewUnknown: isCommunicationReviewerRole(viewer?.role)
  });
  const responseTime = includeResponseTime ? await computeResponseTimeMetrics({ agencyId, days: 7 }).catch(() => null) : null;
  return {...summary,responseTime,canReviewUnknown:isCommunicationReviewerRole(viewer?.role)};
}

export async function getAttentionSummaryBatch({
  agencyIds = [],
  userId,
  scopeToUserId = null,
  viewerByAgency = new Map(),
  accessByAgency = null,
  includeGlobal = true,
  hideSupportReminderSms = false
} = {}) {
  const ids = [...new Set((agencyIds || []).map(Number).filter(n => Number.isSafeInteger(n) && n > 0))].sort((a, b) => a - b);
  if (!ids.length) return { unread: 0, unreadByChannel: {} };
  const placeholders = ids.map(() => '?').join(',');
  const scopeWhere = includeGlobal ? `(c.agency_id IN (${placeholders}) OR c.agency_id IS NULL)` : `c.agency_id IN (${placeholders})`;
  const [activeRows] = await pool.execute(
    `SELECT c.agency_id,
       MAX(CASE WHEN box.id IS NOT NULL AND box.agency_id IS NOT NULL AND c.agency_id IS NOT NULL
         AND box.agency_id<>c.agency_id THEN 1 ELSE 0 END) AS cross_tenant_mailbox,
       MAX(CASE WHEN box.id IS NOT NULL AND ((box.agency_id IS NULL AND c.agency_id IS NOT NULL)
         OR (box.agency_id IS NOT NULL AND c.agency_id IS NULL)) THEN 1 ELSE 0 END) AS cross_global_mailbox
     FROM communication_conversations c
     LEFT JOIN communication_inboxes box ON box.id=c.inbox_id
     WHERE c.archived_at IS NULL
       AND COALESCE(c.is_spam, 0) = 0
       AND COALESCE(c.is_unknown_sender, 0) = 0
       AND (c.snoozed_until IS NULL OR c.snoozed_until <= NOW())
       AND ${scopeWhere}
     GROUP BY c.agency_id`,
    ids
  );
  const { agencyIds: targetAgencyIds, includeGlobal: hasGlobal } = planUnreadBatchScope(ids, activeRows || [], includeGlobal);
  if (!targetAgencyIds.length) return { unread: 0, unreadByChannel: {} };
  const scope = await loadGroupEmailInboxScopeBatch({
    agencyIds: targetAgencyIds,
    userId,
    viewerByAgency,
    accessByAgency,
    includeGlobal: hasGlobal
  });
  const canReviewUnknownAgencyIds = targetAgencyIds.filter(aid => isCommunicationReviewerRole(viewerByAgency.get(aid)?.role));
  return CommunicationConversation.attentionSummaryBatch({
    agencyIds: targetAgencyIds,
    canReviewUnknownAgencyIds,
    userId,
    scopeToUserId,
    ...scope,
    includeGlobal: hasGlobal,
    hideSupportReminderSms
  });
}

export async function getConversationDetail(conversationId, { userId, markRead = true } = {}) {
  // Both must finish before reading message positions, so a later Mark unread
  // still invalidates this fetch's acknowledgment.
  const [readEpoch, initialConversation] = await Promise.all([
    userId ? captureReadEpoch(userId) : null,
    CommunicationConversation.findById(conversationId)
  ]);
  let readAcknowledged = false;
  let conv = initialConversation;
  if (!conv) return null;
  const emailWorkTicket = await resolveConversationEmailTicket(conv, pool);
  let ticketThreadRevision = null;
  if (emailWorkTicket) {
    await syncEmailTicketsToInbox({ agencyId: conv.agency_id, ticketId: conv.support_ticket_id, limit: 1 });
    conv = await CommunicationConversation.findById(conversationId);
    const [[latest]] = await pool.execute('SELECT MAX(id) AS id FROM support_ticket_messages WHERE ticket_id=? AND COALESCE(is_deleted,0)=0', [conv.support_ticket_id]);
    ticketThreadRevision = Number(latest?.id || 0);
  }
  if (conv.channel === 'email' && conv.support_ticket_id) {
    conv = { ...conv, ticket_relationship: emailWorkTicket ? 'email_workflow' : 'related_followup' };
  }
  const [storedMessages,hydrated,context,[managedGroups]]=await Promise.all([
    CommunicationConversation.listMessages(conversationId),
    hydrateChannelMessages(conv),
    buildConversationContext(conv).catch(e=>{console.warn('[email-reader] context unavailable:',e?.code || 'context_failed');return null;}),
    pool.execute('SELECT * FROM managed_workspace_groups WHERE agency_id=?',[conv.agency_id])
  ]);
  let messages=hydrated || storedMessages;
  [conv] = await addSchoolGroupIdentity([withGroupEmailMetadata(conv, userId, managedGroups)]);
  if (conv.channel === 'sms') {
    [conv] = await describeSmsConversations([conv]);
    messages = messages.map(message => {
      if (message.channel !== 'sms' || message.is_internal_note) return message;
      const name = message.direction === 'inbound' ? conv.sms?.recipientName || 'Sender'
        : message.is_auto_reply ? conv.sms?.organizationName || 'Automatic reply'
          : Number(message.author_user_id) === Number(userId) ? 'You' : 'Care team';
      return { ...message, from: { name } };
    });
  }
  if (markRead && userId) {
    let receipt;
    if (conv.channel==='sms' && hydrated && !/^sms:(client|contact):\d+$/.test(conv.external_thread_id||'')) {
      const messageLogId=visibleSmsReadPosition(messages);
      if(messageLogId)receipt=await CommunicationConversation.markSmsReadThrough(conversationId,userId,messageLogId,{observedReadEpoch:readEpoch});
    } else if (emailWorkTicket) receipt=await markSupportTicketReadOrdered({ticketId:emailWorkTicket.id,userId,
      messageId:visibleCommunicationReadPosition(messages,{ticket:true}),observedReadEpoch:readEpoch});
    else receipt=await CommunicationConversation.markRead(conversationId,userId,{
      messageId:visibleCommunicationReadPosition(messages),observedReadEpoch:readEpoch});
    readAcknowledged=receipt?.applied===true;
  }
  return { conversation: conv, messages, context, ticketThreadRevision, readEpoch, readAcknowledged,
    emailWorkActivityId: conv.channel === 'email' ? displayedEmailWorkActivity(messages, !!emailWorkTicket) : null, nextBeforeId: messages.length === 200 ? Math.min(...messages.map(m => Number(m.id))) : null };
}

export async function updateConversation(conversationId, patch, { userId, user = null } = {}) {
  const existing = await CommunicationConversation.findById(conversationId);
  let personalReceipt;
  if (existing?.channel === 'email' && (patch.status !== undefined || patch.ownerUserId !== undefined)) {
    if (patch.status !== undefined && patch.ownerUserId !== undefined) throw supportEmailError('Update email ownership and status separately.', 400, 'EMAIL_WORK_INVALID');
    const allowed = new Set(['status', 'ownerUserId', 'expectedRevision', 'expectedActivityId']);
    if (Object.keys(patch).some(key => !allowed.has(key))) throw supportEmailError('Update email work separately from personal read or draft state.', 400, 'EMAIL_WORK_INVALID');
    await changeEmailWork({ conversationId, user: user || { id: userId },
      action: patch.ownerUserId !== undefined ? 'assign' : 'status', ownerUserId: patch.ownerUserId,
      status: patch.status, expectedRevision: patch.expectedRevision, expectedActivityId: patch.expectedActivityId });
    return CommunicationConversation.findById(conversationId);
  }
  const emailWorkTicket = await resolveConversationEmailTicket(existing, pool);
  const workTicketId = emailWorkTicket?.id || (existing?.channel !== 'email' ? existing?.support_ticket_id : null);
  if (existing && withGroupEmailMetadata({ ...existing, support_ticket_id: workTicketId }, userId).is_ticketed_group) {
    if (Object.keys(patch).some(key => !['markRead','markUnread','messageId','ticketMessageId','smsMessageLogId','observedReadEpoch'].includes(key))) {
      throw supportEmailError('Manage this group message in its linked ticket.', 409, 'GROUP_EMAIL_READ_ONLY');
    }
  }
  if (emailWorkTicket && (patch.markRead || patch.markUnread)) {
    personalReceipt = await markSupportTicketReadOrdered({ticketId:emailWorkTicket.id,userId,unread:!!patch.markUnread,messageId:patch.ticketMessageId,observedReadEpoch:patch.observedReadEpoch});
  }
  const updates = {};
  if (patch.status !== undefined) updates.status = patch.status;
  if (patch.priority !== undefined) updates.priority = patch.priority;
  if (patch.ownerUserId !== undefined) updates.ownerUserId = patch.ownerUserId;
  if (patch.dueAt !== undefined) updates.dueAt = patch.dueAt;
  if (patch.starred !== undefined) updates.starred = !!patch.starred;
  if (patch.archive === true) updates.archivedAt = new Date();
  if (patch.archive === false) updates.archivedAt = null;

  let applyingSnooze = false;
  if (patch.snoozePreset) {
    const until = snoozeUntilPreset(patch.snoozePreset);
    if (until) {
      updates.snoozedUntil = until;
      updates.snoozeRestoreUnread = true;
      applyingSnooze = true;
    }
  }
  if (patch.snoozedUntil !== undefined) {
    updates.snoozedUntil = patch.snoozedUntil;
    if (patch.snoozedUntil) {
      updates.snoozeRestoreUnread = true;
      applyingSnooze = true;
    } else {
      updates.snoozeRestoreUnread = false;
    }
  }
  if (patch.clearSnooze) {
    updates.snoozedUntil = null;
    updates.snoozeRestoreUnread = false;
  }

  if (patch.draftBody !== undefined) {
    updates.draftBody = patch.draftBody;
    updates.draftUpdatedAt = new Date();
  }
  if (patch.isSpam !== undefined) updates.isSpam = !!patch.isSpam;
  if (patch.markUnread && userId && !emailWorkTicket) {
    personalReceipt = await CommunicationConversation.markUnread(conversationId, userId);
  }
  // Snooze leaves Unread: mark read now; wakeExpiredSnoozes restores unread later.
  if ((patch.markRead || applyingSnooze) && userId && !emailWorkTicket) {
    if (patch.smsMessageLogId != null && !applyingSnooze) {
      const messageLogId = Number(patch.smsMessageLogId);
      if (existing?.channel !== 'sms' || !Number.isSafeInteger(messageLogId) || messageLogId < 1) {
        throw supportEmailError('Choose a message in this text conversation.', 400);
      }
      personalReceipt = await CommunicationConversation.markSmsReadThrough(conversationId,userId,messageLogId,{observedReadEpoch:patch.observedReadEpoch});
    } else {
      personalReceipt = await CommunicationConversation.markRead(conversationId,userId,{messageId:patch.messageId,observedReadEpoch:patch.observedReadEpoch});
    }
  }
  const result = await CommunicationConversation.update(conversationId,updates);
  return personalReceipt ? {...result,readAcknowledged:personalReceipt.applied,readEpoch:personalReceipt.readEpoch} : result;
}

export async function reviewInboxNotices({ agencyId, userId, category, conversationIds = [], viewer = null }) {
  if (!INBOX_REVIEW_CATEGORIES.includes(category)) throw supportEmailError('Choose a review category.', 400);
  const requested = new Set(conversationIds.map(Number).filter(Number.isSafeInteger));
  const reviewed = [];
  const reviewBefore = new Date();
  // Query each page after marking it read. No offset can skip rows as the queue shrinks.
  for (;;) {
    const rows = await listConversations({ agencyId, userId, viewer, scopeToUserId: userId,
      category, filter: 'unread', syncTickets: false, limit: 200, reviewBefore });
    const batch = rows.filter(row => !requested.size || requested.has(Number(row.id)));
    if (!batch.length) break;
    for (const row of batch) {
      await pool.execute(`INSERT INTO communication_conversation_reads (conversation_id,user_id,last_read_at,forced_unread)
        SELECT id,?,LEAST(COALESCE(last_message_at,created_at),?),0 FROM communication_conversations WHERE id=? AND agency_id=?
        ON DUPLICATE KEY UPDATE last_read_at=GREATEST(last_read_at,VALUES(last_read_at)),forced_unread=0`, [userId, reviewBefore, row.id, agencyId]);
      reviewed.push(Number(row.id));
    }
    if (requested.size || rows.length < 200) break;
  }
  return { reviewed: reviewed.length };
}

function normalizeAddressList(list) {
  if (!list) return [];
  let raw = [];
  if (typeof list === 'string') {
    raw = list
      .split(/[,;]/)
      .map((s) => s.trim())
      .filter(Boolean)
      .map((email) => ({ email }));
  } else if (Array.isArray(list)) {
    raw = list
      .map((item) => {
        if (typeof item === 'string') return { email: item.trim() };
        if (item?.email) return { email: String(item.email).trim(), name: item.name || null };
        return null;
      })
      .filter((x) => x?.email);
  }
  return dedupeAddressList(raw);
}

async function resolveConversationSendMailbox(conv, inbox, userId) {
  let keepMessagesRoute = false;
  if (Number(conv.owner_user_id) === Number(userId) && ['messages', 'messages_at_tenant'].includes(inbox?.identity_key)) {
    const [[link]] = await pool.execute(`SELECT 1 FROM communication_links
      WHERE conversation_id=? AND entity_type='client' AND label='Automated school contact plan' LIMIT 1`, [conv.id]);
    keepMessagesRoute = !!link;
  }
  return resolveEmailSendMailbox({ agencyId: conv.agency_id || inbox?.agency_id, userId, inbox, keepMessagesRoute });
}

export async function replyToConversation(conversationId, payload, { userId, intentContext = null } = {}) {
  const conv = await CommunicationConversation.findById(conversationId);
  if (!conv) throw new Error('Conversation not found');
  if (intentContext) assertConversaIntentScope(intentContext, userId, conv.agency_id);
  const emailWorkTicket = await resolveConversationEmailTicket(conv, pool);
  const workTicketId = emailWorkTicket?.id || (conv.channel !== 'email' ? conv.support_ticket_id : null);
  if (withGroupEmailMetadata({ ...conv, support_ticket_id: workTicketId }, userId).is_ticketed_group) {
    throw supportEmailError('Reply from the linked ticket to keep the group response and assignment in sync.', 409, 'GROUP_EMAIL_READ_ONLY');
  }

  if (['sms', 'call', 'voicemail'].includes(String(conv.channel || ''))) {
    const isInternal = String(payload.mode || '').toLowerCase() === 'internal' || !!payload.isInternalNote;
    if (String(conv.channel) === 'sms' && !isInternal) {
      return replySmsConversation(conversationId, conv, payload, { userId, intentContext });
    }
    if (!isInternal) {
      throw new Error('External reply is only available for email and SMS. Use Internal note for call/voicemail threads.');
    }
  }

  const mode = String(payload.mode || 'reply').toLowerCase(); // reply | reply_all | forward | internal
  const isInternal = mode === 'internal' || !!payload.isInternalNote;

  if (emailWorkTicket) {
    if (isInternal) {
      const text = String(payload.text || '').trim();
      if (!text) throw supportEmailError('An internal note is required.', 400);
      const enc = encryptSupportEmailText(text);
      const [saved] = await pool.execute(`INSERT INTO support_ticket_messages
        (ticket_id,author_user_id,author_role,body,body_ciphertext,body_iv,body_auth_tag,encryption_key_id,is_internal)
        VALUES (?,?,'internal',?,?,?,?,?,1)`, [conv.support_ticket_id, userId, enc.plain, enc.ciphertext, enc.iv, enc.authTag, enc.keyId]);
      await syncEmailTicketsToInbox({ agencyId: conv.agency_id, ticketId: conv.support_ticket_id, limit: 1 });
      return { messageId: saved.insertId, ticketMessageId: saved.insertId, sent: false, internal: true };
    }
    if (mode !== 'reply' || payload.scheduledSendAt || payload.schedulePreset || payload.cc?.length || payload.bcc?.length) {
      throw supportEmailError('Use Reply in the linked ticket to send to the school contact from the shared address.', 400);
    }
    const result = await sendSupportTicketEmailReply({ ticketId: conv.support_ticket_id, actorUserId: userId,
      body: payload.text, clientRequestId: payload.clientRequestId, expectedLastMessageId: payload.expectedLastMessageId,
      draftSnapshotId: payload.draftSnapshotId || null, senderIdentityId: payload.senderIdentityId || null,
      senderMode: payload.senderMode || 'staff', attachments: payload.attachments || null,
      desiredStatus: payload.setStatus === 'resolved' ? 'closed' : 'answered' });
    if (!result.sent) throw supportEmailError(result.status === 'queued'
      ? 'Reply is waiting for approval. It has not been sent.' : 'Reply was not confirmed as sent. Review its delivery status in the ticket.', 409);
    return { ...result, ticketMessageId: result.messageId };
  }

  if (conv.channel === 'email' && payload.setStatus && !EMAIL_WORK_STATUSES.includes(payload.setStatus)) {
    throw supportEmailError('Choose an email work status before sending.', 400, 'EMAIL_WORK_INVALID');
  }
  const nativeWorkSnapshot = conv.channel === 'email' && mode !== 'forward' && (!isInternal || payload.setStatus)
    ? await captureNativeEmailWork(conv) : null;
  if (isInternal) {
    const msgId = await CommunicationConversation.addMessage({
      conversationId,
      channel: conv.channel || 'email',
      direction: 'internal',
      authorUserId: userId,
      bodyText: payload.text || '',
      bodyHtml: payload.html || null,
      isInternalNote: true,
      sentAt: new Date()
    });
    if (payload.setStatus) {
      if (nativeWorkSnapshot) await applyNativeEmailWorkCompletion(nativeWorkSnapshot, payload.setStatus);
      else await CommunicationConversation.update(conversationId, { status: payload.setStatus });
    }
    return { messageId: msgId, sent: false, internal: true };
  }

  const inbox = conv.inbox_id ? await CommunicationInbox.findById(conv.inbox_id) : null;
  const senderIdentityId = inbox?.sender_identity_id;
  if (!senderIdentityId) {
    throw new Error('No sender identity configured for this inbox. Select a shared inbox with a From address.');
  }

  const participants = await CommunicationConversation.listParticipants(conversationId);
  const primary = participants.find((p) => p.is_primary) || participants[0];
  const messages = await CommunicationConversation.listMessages(conversationId);
  const lastInbound = [...messages].reverse().find((m) => m.direction === 'inbound' && !m.is_internal_note);
  const replyHeaders = emailReplyHeaders(messages, mode);

  let to = normalizeAddressList(payload.to);
  let cc = normalizeAddressList(payload.cc);
  const bcc = normalizeAddressList(payload.bcc);

  if (!to.length && mode !== 'forward') {
    const lastSent = [...messages].reverse().find((m) => m.direction === 'outbound' && !m.is_internal_note && (m.send_status || 'sent') === 'sent');
    const replyAddress = lastInbound?.from?.replyTo;
    const inboundSender = replyAddress && String(replyAddress).toLowerCase() !== String(inbox.from_email).toLowerCase() ? {email:replyAddress} : lastInbound?.from;
    to = normalizeAddressList(inboundSender ? [inboundSender] : lastSent?.to);
    if (!to.length && primary?.email) to = [{ email: primary.email, name: primary.display_name }];
  }
  if (mode === 'reply_all' && lastInbound && payload.cc == null) {
    const extra = [
      ...(Array.isArray(lastInbound.to) ? lastInbound.to : []),
      ...(Array.isArray(lastInbound.cc) ? lastInbound.cc : [])
    ];
    const seen = new Set(to.map((t) => t.email.toLowerCase()));
    const inboxEmail = String(inbox.from_email || '').toLowerCase();
    for (const a of extra) {
      const email = String(a?.email || a || '').toLowerCase();
      if (!email || email === inboxEmail || seen.has(email)) continue;
      seen.add(email);
      cc.push({ email, name: a?.name || null });
    }
  }
  // Never put the same address on To and Cc/Bcc (causes duplicate copies in Gmail).
  to = dedupeAddressList(to);
  cc = dedupeAddressList(cc, new Set(to.map((t) => t.email.toLowerCase())));
  const bccFinal = dedupeAddressList(
    bcc,
    new Set([...to, ...cc].map((t) => t.email.toLowerCase()))
  );

  if (!to.length) throw new Error('Recipient (To) is required');

  // Blocked sender/recipient guard (agency + personal contact blocks)
  for (const addr of [...to, ...cc, ...bccFinal]) {
    const blocked = await isAddressBlocked(conv.agency_id, addr.email, { ownerUserId: userId });
    if (blocked) throw new Error(`Blocked address: ${addr.email}`);
  }

  if (mode === 'forward') {
    const original = [...messages].reverse().find((m) => !m.is_internal_note && (m.send_status || 'sent') === 'sent');
    const quoted = original && !payload.quotedText ? `\n\n---------- Forwarded message ----------\nFrom: ${original.from?.email || ''}\nSubject: ${original.subject || conv.subject || ''}\n\n${original.body_text || ''}` : '';
    const subject = payload.subject || conv.subject || '(no subject)';
    const originalAttachments = original ? await loadOutboundAttachments(original.id) : [];
    const forwarded = await composeNewEmail({
      agencyId: conv.agency_id, inboxId: conv.inbox_id, userId, intentContext,
      payload: {
        ...payload, to, cc, bcc: bccFinal, attachments: [...originalAttachments, ...(payload.attachments || [])],
        subject: /^fwd:/i.test(subject) ? subject : `Fwd: ${subject}`,
        text: `${payload.text || ''}${quoted}`,
        html: payload.html ? `${payload.html}${plainTextToHtml(quoted)}` : null
      }
    });
    return { ...forwarded, forwardedConversationId: forwarded.id };
  }

  for (const recipient of [...to, ...cc]) {
    if (participants.some((p) => String(p.email || '').toLowerCase() === recipient.email.toLowerCase())) continue;
    await CommunicationConversation.upsertParticipant(conversationId, {
      kind: 'email', email: recipient.email, displayName: recipient.name || recipient.email, isPrimary: false
    });
  }

  const subjectBase = payload.subject || conv.subject || '';
  const senderMailbox = await resolveConversationSendMailbox(conv, inbox, userId);
  let subject = subjectBase;
  if (mode === 'forward' && !/^fwd:/i.test(subject)) subject = `Fwd: ${subjectBase}`;
  else if (mode !== 'forward' && !/^re:/i.test(subject)) subject = `Re: ${subjectBase}`;

  const deliveryPlan = payload.deliveryPlan || (payload.availabilityChoiceRequired || payload.deliveryChoice
    ? await planEmailDelivery({agencyId:conv.agency_id,userId,to,cc,bcc:bccFinal,choice:payload.deliveryChoice,requireChoice:!!payload.availabilityChoiceRequired}) : null);
  let scheduleAt = resolveScheduleAt(payload);
  if (deliveryPlan?.scheduledAt && (!scheduleAt || new Date(deliveryPlan.scheduledAt)>scheduleAt)) scheduleAt=new Date(deliveryPlan.scheduledAt);
  const undoMs = scheduleAt ? 0 : resolveUndoDelayMs(payload);
  const useDelayUndo = !scheduleAt && undoMs > 0;

  if (scheduleAt || useDelayUndo) {
    const when = scheduleAt || new Date(Date.now() + undoMs);
    const msgId = await CommunicationConversation.addMessage({
      conversationId,
      channel: 'email',
      direction: 'outbound',
      authorUserId: userId,
      from: { email: senderMailbox.fromEmail, name: senderMailbox.displayName, replyTo: senderMailbox.replyTo },
      to,
      cc,
      bcc: bccFinal,
      subject,
      bodyText: payload.text || '',
      bodyHtml: payload.html || null,
      inReplyTo: replyHeaders.inReplyTo,
      referencesHeader: replyHeaders.referencesHeader,
      sendStatus: 'preparing',
      scheduledSendAt: when,
      undoExpiresAt: when,
      sentAt: null
    });
    if (intentContext) await intentContext.linkReference({ conversationId: conv.id, messageId: msgId });
    await prepareMessageAttachments(msgId, payload.attachments);
    await recordEmailDeliveryChoice(msgId, userId, deliveryPlan);
    await CommunicationConversation.updateMessage(msgId, { sendStatus: 'scheduled' });
    const nextStatus = payload.setStatus || 'waiting_on_them';
    if (nativeWorkSnapshot) await applyNativeEmailWorkCompletion(nativeWorkSnapshot, nextStatus);
    else await CommunicationConversation.update(conversationId, { status: nextStatus });
    return {
      messageId: msgId,
      sent: false,
      scheduled: true,
      scheduledSendAt: when,
      undoExpiresAt: when
    };
  }

  const msgId = await CommunicationConversation.addMessage({
    conversationId,
    channel: 'email',
    direction: 'outbound',
    authorUserId: userId,
    from: { email: senderMailbox.fromEmail, name: senderMailbox.displayName, replyTo: senderMailbox.replyTo },
    to,
    cc,
    bcc: bccFinal,
    subject,
    bodyText: payload.text || '',
    bodyHtml: payload.html || null,
    inReplyTo: replyHeaders.inReplyTo,
    referencesHeader: replyHeaders.referencesHeader,
    sendStatus: 'preparing',
    sentAt: null
  });

  if (intentContext) await intentContext.linkReference({ conversationId: conv.id, messageId: msgId });
  await prepareMessageAttachments(msgId, payload.attachments);
  await recordEmailDeliveryChoice(msgId, userId, deliveryPlan);
  const sendResult = await deliverPreparedMessage(msgId, () => deliverOutboundEmail({
    conv,
    inbox,
    senderIdentityId,
    userId,
    to,
    cc,
    bcc: bccFinal,
    subject,
    text: payload.text,
    html: payload.html,
    attachments: payload.attachments,
    inReplyTo: replyHeaders.inReplyTo,
    referencesHeader: replyHeaders.referencesHeader
  }));

  if (sendResult?.threadId) await CommunicationConversation.update(conv.id, { externalThreadId: sendResult.threadId });
  const undoExpiresAt = new Date(Date.now() + UNDO_WINDOW_MS);
  await CommunicationConversation.updateMessage(msgId, { sendStatus: 'sent', sentAt: new Date(), internetMessageId: sendResult.internetMessageId || sendResult.id });
  const nextStatus = payload.setStatus || 'waiting_on_them';
  if (nativeWorkSnapshot) await applyNativeEmailWorkCompletion(nativeWorkSnapshot, nextStatus);
  else await CommunicationConversation.update(conversationId, { status: nextStatus });

  return { messageId: msgId, sent: true, provider: sendResult, undoExpiresAt };
}

export function resolveScheduleAt(payload) {
  if (payload.scheduledSendAt) {
    const d = new Date(payload.scheduledSendAt);
    if (!Number.isNaN(d.getTime()) && d.getTime() > Date.now() + 5000) return d;
  }
  const preset = String(payload.schedulePreset || '').toLowerCase();
  if (!preset) return null;
  return resolveSchedulePresetAt(preset, {
    timeZone: payload.timeZone || payload.timezone || DEFAULT_SCHEDULE_TZ
  });
}

async function prepareMessageAttachments(messageId, attachments) {
  try { await persistOutboundAttachments(messageId, attachments); }
  catch (e) {
    await CommunicationConversation.updateMessage(messageId, { sendStatus: 'failed' });
    throw e;
  }
}

async function deliverPreparedMessage(messageId, deliver) {
  await CommunicationConversation.updateMessage(messageId, { sendStatus: 'sending' });
  try { return assertOutboundEmailDelivered(await deliver()); }
  catch (e) {
    await CommunicationConversation.updateMessage(messageId, { sendStatus: 'failed' });
    throw e;
  }
}
const loadScheduledAttachments = loadOutboundAttachments;
// Sent attachments remain available for downloads and forwarding.
async function cleanupScheduledAttachments() {}

async function deliverOutboundEmail({
  conv,
  inbox,
  senderIdentityId,
  userId,
  to,
  cc,
  bcc,
  subject,
  text,
  html,
  attachments,
  inReplyTo,
  referencesHeader = null,
  personalReminderId = null,
  schoolContactDraft = null,
  blindClientRecipient = false,
  appointmentReplyRouting = false
}) {
  if (await resolveConversationEmailTicket(conv, pool)) throw supportEmailError('Send this reply from the linked support ticket so its shared sender and history are preserved.', 409);
  let mailbox = appointmentReplyRouting
    ? await resolveEmailSendMailbox({ agencyId: conv.agency_id, userId, inbox, appointmentReplyRouting: true })
    : await resolveConversationSendMailbox(conv, inbox, userId);
  if(personalReminderId) {
    const {personalReplySendMailbox}=await import('./personalThreadReminder.service.js');
    mailbox=await personalReplySendMailbox({reminderId:personalReminderId,conversationId:conv.id,inbox,userId,to,cc,bcc});
  }
  let fromDisplayName = mailbox.displayName;
  try {
    const [senderRows] = await pool.execute(
      `SELECT first_name, last_name FROM users WHERE id = ? LIMIT 1`,
      [userId]
    );
    const name = [senderRows?.[0]?.first_name, senderRows?.[0]?.last_name].filter(Boolean).join(' ').trim();
    if (name) fromDisplayName = name;
  } catch {
    /* keep mailbox name */
  }
  const bodyHtml = html || (text ? plainTextToHtml(text) : null);
  if (schoolContactDraft) {
    const {validateSchoolContactStaffDraft}=await import('./schoolContactStaffEmail.service.js');
    await validateSchoolContactStaffDraft({agencyId:conv.agency_id,userId,draft:schoolContactDraft});
  }
  return assertOutboundEmailDelivered(
    await sendEmailFromIdentity({
      senderIdentityId: mailbox.identity.id,
      to: to.map((t) => t.email).join(', '),
      cc: cc.length ? cc.map((c) => c.email).join(', ') : null,
      bcc: bcc.length ? bcc.map((b) => b.email).join(', ') : null,
      subject,
      text: text || null,
      html: bodyHtml,
      attachments: attachments || null,
      inReplyTo: inReplyTo || null,
      references: referencesHeader || inReplyTo || null,
      threadId: conv.external_thread_id || null,
      source: 'manual',
      blindClientRecipient,
      generatedByUserId: userId,
      userId: null,
      clientId: null,
      templateType: 'hub_email',
      replyToOverride: mailbox.replyTo,
      fromDisplayNameOverride: fromDisplayName
    })
  );
}

export async function undoOutboundMessage(conversationId, messageId, { userId } = {}) {
  const msg = await CommunicationConversation.findMessageById(messageId);
  if (!msg || Number(msg.conversation_id) !== Number(conversationId)) {
    throw new Error('Message not found');
  }
  if (msg.direction !== 'outbound' || msg.is_internal_note) {
    throw new Error('Only outbound messages can be undone');
  }
  if (Number(msg.author_user_id) !== Number(userId)) throw Object.assign(new Error('Only the sender can undo this message'), { status: 403 });
  if (msg.send_status === 'scheduled') {
    const [cancelled] = await pool.execute(`UPDATE communication_messages SET send_status = 'cancelled' WHERE id = ? AND send_status = 'scheduled' AND author_user_id = ?`, [messageId, userId]);
    if (cancelled.affectedRows !== 1) throw Object.assign(new Error('Delivery has started; this message can no longer be undone'), { status: 409 });
    await cleanupScheduledAttachments(messageId);
    let attachments = []; let attachmentRestoreFailed = false;
    try { attachments = await loadOutboundAttachments(messageId); } catch { attachmentRestoreFailed = true; }
    return {
      attachments, attachmentRestoreFailed,
      cancelled: true,
      scheduled: true,
      body: msg.body_text || '',
      subject: msg.subject || '',
      to: msg.to || [],
      cc: msg.cc || [],
      bcc: msg.bcc || [],
      channel: 'email',
      conversationId: Number(conversationId),
      messageId: Number(messageId)
    };
  }
  if (msg.send_status === 'sent') {
    // Already delivered — cannot recall from remote mailbox; reject if past window.
    throw new Error('Message already sent. Use Undo within the delay window before delivery.');
  }
  throw new Error('Message cannot be undone');
}

export async function processScheduledOutboundSends({ limit = 40 } = {}) {
  const due = await CommunicationConversation.listDueScheduledMessages({ limit });
  let sent = 0;
  let failed = 0;
  let deferred = 0;
  let skipped = 0;
  for (const row of due) {
    let caseloadDraftId;
    try {
      // Claim before any async work so concurrent workers cannot double-send.
      const claimed = await CommunicationConversation.claimScheduledMessage(row.id);
      if (!claimed) {
        skipped += 1;
        continue;
      }

      const conv = await CommunicationConversation.findById(row.conversation_id);
      const inbox = conv?.inbox_id ? await CommunicationInbox.findById(conv.inbox_id) : null;
      if (!inbox?.sender_identity_id) {
        await CommunicationConversation.updateMessage(row.id, { sendStatus: 'failed' });
        failed += 1;
        continue;
      }
      const to = dedupeAddressList(
        typeof row.to_json === 'string' ? JSON.parse(row.to_json || '[]') : row.to_json || []
      );
      const cc = dedupeAddressList(
        typeof row.cc_json === 'string' ? JSON.parse(row.cc_json || '[]') : row.cc_json || [],
        new Set(to.map((a) => String(a.email || '').toLowerCase()))
      );
      const bcc = dedupeAddressList(
        typeof row.bcc_json === 'string' ? JSON.parse(row.bcc_json || '[]') : row.bcc_json || [],
        new Set([...to, ...cc].map((a) => String(a.email || '').toLowerCase()))
      );

      // The sender's scheduled time/undo window has elapsed. Never re-hold
      // work email based on recipient availability or personal notification settings.

      const attachments = await loadScheduledAttachments(row.id);
      const storedFrom=typeof row.from_json==='string'?JSON.parse(row.from_json||'{}'):row.from_json||{};
      // Keep only server-generated workflow/staff/client IDs in the queued
      // envelope. Current assignment and individual ROI are checked at delivery,
      // including when they changed during the sender's undo window.
      const schoolContactDraft=storedFrom.schoolContact?{
        _schoolContact:{workflowId:Number(storedFrom.schoolContact.workflowId),staffUserId:Number(storedFrom.schoolContact.staffUserId)},
        clientIds:storedFrom.schoolContactClientIds,
        to:to.map(x=>x.email).join(', '),cc:cc.map(x=>x.email).join(', '),bcc:bcc.map(x=>x.email).join(', ')
      }:null;
      const blindClientRecipient = Array.isArray(storedFrom.caseloadClientIds);
      if (blindClientRecipient) {
        caseloadDraftId = storedFrom.caseloadDraftId;
        const { validateQueuedCaseloadRecipient } = await import('./caseloadEmail.service.js');
        await validateQueuedCaseloadRecipient({
          agencyId: conv.agency_id, userId: row.author_user_id, to, cc, bcc, clientIds: storedFrom.caseloadClientIds
        });
      }
      const sendResult = await deliverOutboundEmail({
        conv,
        inbox,
        senderIdentityId: inbox.sender_identity_id,
        userId: row.author_user_id,
        to: blindClientRecipient ? bcc : to,
        cc,
        bcc: blindClientRecipient ? [] : bcc,
        blindClientRecipient,
        subject: row.subject,
        text: row.body_text,
        html: row.body_html,
        attachments,
        inReplyTo: row.in_reply_to,
        referencesHeader: row.references_header,
        personalReminderId: row.personal_reply_reminder_id,
        schoolContactDraft,
        appointmentReplyRouting: storedFrom.appointmentReplyRouting === true && Number(conv.owner_user_id) === Number(row.author_user_id)
      });
      if (sendResult?.threadId) await CommunicationConversation.update(conv.id, { externalThreadId: sendResult.threadId });
      await CommunicationConversation.updateMessage(row.id, {
        sendStatus: 'sent',
        sentAt: new Date(),
        scheduledSendAt: null,
        undoExpiresAt: null,
        internetMessageId: sendResult?.internetMessageId || sendResult?.id || null
      });
      await pool
        .execute(`UPDATE communication_messages SET send_claimed_at = NULL WHERE id = ?`, [row.id])
        .catch(() => null);
      try {
        await CommunicationConversation.update(row.conversation_id, {
          snoozedUntil: null,
          snoozeRestoreUnread: false
        });
      } catch {
        /* ignore */
      }
      await cleanupScheduledAttachments(row.id);
      sent += 1;
    } catch (e) {
      if (caseloadDraftId && e.emailRetryAfterSeconds) {
        const nextSend = new Date(Date.now() + e.emailRetryAfterSeconds * 1000);
        try {
          await pool.execute(
            `UPDATE communication_messages
             SET send_status = 'scheduled', scheduled_send_at = ?, send_claimed_at = NULL
             WHERE author_user_id = ? AND JSON_UNQUOTE(JSON_EXTRACT(from_json, '$.caseloadDraftId')) = ?
               AND ((id = ? AND send_status = 'sending') OR (send_status = 'scheduled' AND scheduled_send_at < ?))`,
            [nextSend, row.author_user_id, caseloadDraftId, row.id, nextSend]
          );
          deferred += 1;
          continue;
        } catch { /* mark the claimed email failed if the queue update failed */ }
      }
      console.warn('[unifiedInbox] scheduled send failed:', e?.message || e);
      await CommunicationConversation.updateMessage(row.id, { sendStatus: 'failed' }).catch(() => {});
      failed += 1;
    }
  }
  return { processed: due.length, sent, failed, deferred, skipped };
}

export async function markConversationSpam(conversationId, { userId, blockSender = true } = {}) {
  const conv = await CommunicationConversation.findById(conversationId);
  if (!conv) throw new Error('Conversation not found');
  const participants = await CommunicationConversation.listParticipants(conversationId);
  const primary = participants.find((p) => p.is_primary) || participants[0];
  if (blockSender && primary?.email && conv.agency_id) {
    await blockAddress({
      agencyId: conv.agency_id,
      address: primary.email,
      addressKind: 'email',
      reason: `Spam from conversation #${conversationId}`,
      createdByUserId: userId
    });
  }
  return CommunicationConversation.update(conversationId, {
    isSpam: true,
    archivedAt: new Date(),
    status: 'resolved'
  });
}

export async function blockAddress({ agencyId, address, addressKind = 'email', reason, createdByUserId } = {}) {
  const addr = String(address || '').trim().toLowerCase();
  if (!agencyId || !addr) throw new Error('agencyId and address are required');
  await pool.execute(
    `INSERT INTO communication_blocked_addresses
     (agency_id, address, address_kind, reason, created_by_user_id)
     VALUES (?, ?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE reason = COALESCE(VALUES(reason), reason)`,
    [agencyId, addr, addressKind === 'phone' ? 'phone' : 'email', reason || null, createdByUserId || null]
  );
  return { ok: true, address: addr };
}

export async function isAddressBlocked(agencyId, address, { ownerUserId = null } = {}) {
  if (!agencyId || !address) return false;
  const email = String(address).trim().toLowerCase();
  const [rows] = await pool.execute(
    `SELECT id FROM communication_blocked_addresses
     WHERE agency_id = ? AND address_kind = 'email' AND address = ?
     LIMIT 1`,
    [agencyId, email]
  ).catch(() => [[]]);
  if (rows && rows[0]) return true;
  if (ownerUserId) {
    try {
      const UserCommunicationContact = (await import('../models/UserCommunicationContact.model.js')).default;
      const blocked = await UserCommunicationContact.isBlocked({
        ownerUserId,
        agencyId,
        email
      });
      if (blocked) return true;
    } catch {
      /* ignore */
    }
  }
  return false;
}

export async function exportConversation(conversationId, { format = 'html' } = {}) {
  const detail = await getConversationDetail(conversationId, { markRead: false });
  if (!detail) throw new Error('Conversation not found');
  const { conversation: conv } = detail;
  let messages = [...detail.messages];
  while (messages.length && messages.length % 200 === 0) {
    const older=await CommunicationConversation.listMessages(conversationId,{beforeId:Math.min(...messages.map(m=>Number(m.id))),limit:200});
    if(!older.length)break; messages=[...older,...messages];
    if(older.length<200)break;
  }
  const title = conv.subject || `Conversation #${conv.id}`;
  if (format === 'txt') {
    const lines = [
      title,
      `Channel: ${conv.channel}`,
      `Status: ${conv.status}`,
      ''
    ];
    for (const m of messages || []) {
      const when = m.sent_at || m.created_at || '';
      const who = m.from?.name || m.from?.email || (m.is_internal_note ? 'Internal' : m.direction);
      lines.push(`--- ${when} · ${who} ---`);
      lines.push(m.body_text || String(m.body_html || '').replace(/<[^>]+>/g, ' '));
      lines.push('');
    }
    return { contentType: 'text/plain; charset=utf-8', filename: `conversation-${conv.id}.txt`, body: lines.join('\n') };
  }

  const html = communicationPrintDocument(title,[{subject:title,messages:messages.filter(m=>!m.is_internal_note)}]);
  return { contentType:'text/html; charset=utf-8', filename:`conversation-${conv.id}.html`, body:html };
}

function escapeHtml(s) {
  return String(s || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

const plainTextToHtml = plainEmailHtml;

export async function composeNewEmail({ agencyId, inboxId, userId, payload, appointmentReplyRouting = false, intentContext = null }) {
  if (intentContext) assertConversaIntentScope(intentContext, userId, agencyId);
  if(payload._schoolContact){
    const {validateSchoolContactStaffDraft}=await import('./schoolContactStaffEmail.service.js');
    await validateSchoolContactStaffDraft({agencyId,userId,draft:payload});
  }
  if (payload.clientId) {
    const { resolveClientRecordAccess } = await import('./clientRecordAccess.service.js');
    const [actors] = await pool.execute('SELECT role FROM users WHERE id = ?', [userId]);
    const access = await resolveClientRecordAccess({ userId, role: actors[0]?.role, clientId: payload.clientId });
    if (!access.ok || Number(access.client.agency_id) !== Number(agencyId)) throw Object.assign(new Error('Client communication access denied'), { status: 403 });
  }
  const requestedInbox = inboxId ? await CommunicationInbox.findById(inboxId) : null;
  const mailbox = await resolveEmailSendMailbox({ agencyId, userId, inbox: requestedInbox, appointmentReplyRouting });
  const inbox = mailbox.inbox;
  if (!inbox?.id || !mailbox.identity?.id) {
    throw new Error('Select an inbox with a configured From address');
  }
  const to = dedupeAddressList(normalizeAddressList(payload.to));
  if (!to.length) throw new Error('Recipient (To) is required');
  const cc = dedupeAddressList(
    normalizeAddressList(payload.cc),
    new Set(to.map((t) => t.email.toLowerCase()))
  );
  const bcc = dedupeAddressList(
    normalizeAddressList(payload.bcc),
    new Set([...to, ...cc].map((t) => t.email.toLowerCase()))
  );
  const subject = payload.subject || '(no subject)';
  const clientFiling = await resolveEmailClientFiling({agencyId,userId,to,cc,bcc,clientIds:payload.clientIds || (payload.clientId ? [payload.clientId] : []),defer:payload.deferClientFiling});

  for (const addr of [...to, ...cc, ...bcc]) {
    const blocked = await isAddressBlocked(agencyId, addr.email, { ownerUserId: userId });
    if (blocked) throw new Error(`Blocked address: ${addr.email}`);
  }

  const deliveryPlan = payload.deliveryPlan || (payload.availabilityChoiceRequired || payload.deliveryChoice
    ? await planEmailDelivery({agencyId,userId,to,cc,bcc,choice:payload.deliveryChoice,requireChoice:!!payload.availabilityChoiceRequired}) : null);

  // Auto-save outbound recipients as safe contacts for this user
  try {
    const UserCommunicationContact = (await import('../models/UserCommunicationContact.model.js')).default;
    for (const addr of to) {
      await UserCommunicationContact.upsertSafe({
        agencyId,
        ownerUserId: userId,
        email: addr.email,
        displayName: addr.name || null,
        source: 'outbound'
      });
    }
  } catch (e) {
    console.warn('[unifiedInbox] contact upsert failed:', e?.message || e);
  }

  const fromEmail = mailbox.fromEmail;
  const replyTo = mailbox.replyTo;
  let fromDisplayName = mailbox.displayName;
  const appointmentReplyEnvelope = appointmentReplyRouting ? { appointmentReplyRouting: true } : {};
  const schoolContactEnvelope=payload._schoolContact?{
    schoolContact:{workflowId:Number(payload._schoolContact.workflowId),staffUserId:Number(payload._schoolContact.staffUserId)},
    schoolContactClientIds:clientFiling.clientIds
  }:{};
  try {
    const [senderRows] = await pool.execute(
      `SELECT first_name, last_name FROM users WHERE id = ? LIMIT 1`,
      [userId]
    );
    const su = senderRows?.[0] || {};
    const name = [su.first_name, su.last_name].filter(Boolean).join(' ').trim();
    if (name) fromDisplayName = name;
  } catch {
    /* keep mailbox display name */
  }

  const bodyHtml = payload.html || (payload.text ? plainTextToHtml(payload.text) : null);

  const conv = await CommunicationConversation.create({
    agencyId,
    inboxId: inbox.id,
    channel: 'email',
    subject,
    status: 'waiting_on_them',
    ownerUserId: userId,
    lastMessageAt: new Date(),
    lastMessagePreview: previewText(payload.text || payload.html)
  });

  await linkConversationClients(conv.id, clientFiling.clientIds, {deferred:clientFiling.deferred});

  for (const [index, recipient] of [...to, ...cc].entries()) {
    await CommunicationConversation.upsertParticipant(conv.id, {
      kind: 'email', email: recipient.email,
      displayName: recipient.name || recipient.email, isPrimary: index === 0
    });
  }

  let scheduleAt = resolveScheduleAt(payload);
  if (deliveryPlan?.scheduledAt && (!scheduleAt || new Date(deliveryPlan.scheduledAt)>scheduleAt)) scheduleAt=new Date(deliveryPlan.scheduledAt);
  const undoMs = scheduleAt ? 0 : resolveUndoDelayMs(payload);

  if (scheduleAt || undoMs > 0) {
    const when = scheduleAt || new Date(Date.now() + undoMs);
    const msgId = await CommunicationConversation.addMessage({
      conversationId: conv.id,
      channel: 'email',
      direction: 'outbound',
      authorUserId: userId,
      from: { email: fromEmail, name: fromDisplayName, replyTo, ...appointmentReplyEnvelope, ...schoolContactEnvelope },
      to,
      cc,
      bcc,
      subject,
      bodyText: payload.text || '',
      bodyHtml: bodyHtml || null,
      sendStatus: 'preparing',
      scheduledSendAt: when,
      undoExpiresAt: when,
      sentAt: null
    });
    if (intentContext) await intentContext.linkReference({ conversationId: conv.id, messageId: msgId });
    await prepareMessageAttachments(msgId, payload.attachments);
    await recordEmailDeliveryChoice(msgId, userId, deliveryPlan);
    await CommunicationConversation.updateMessage(msgId, { sendStatus: 'scheduled' });
    return {
      ...conv,
      id: conv.id,
      messageId: msgId,
      scheduled: true,
      sent: false,
      scheduledSendAt: when,
      undoExpiresAt: when
    };
  }

  const msgId = await CommunicationConversation.addMessage({
    conversationId: conv.id,
    channel: 'email',
    direction: 'outbound',
    authorUserId: userId,
    from: { email: fromEmail, name: fromDisplayName, replyTo, ...appointmentReplyEnvelope, ...schoolContactEnvelope },
    to,
    cc,
    bcc,
    subject,
    bodyText: payload.text || '',
    bodyHtml: bodyHtml || null,
    sendStatus: 'preparing',
    sentAt: null
  });

  if (intentContext) await intentContext.linkReference({ conversationId: conv.id, messageId: msgId });
  await prepareMessageAttachments(msgId, payload.attachments);
  await recordEmailDeliveryChoice(msgId, userId, deliveryPlan);
  const sendResult = await deliverPreparedMessage(msgId, async () => {
    if(payload._schoolContact){
      const {validateSchoolContactStaffDraft}=await import('./schoolContactStaffEmail.service.js');
      await validateSchoolContactStaffDraft({agencyId,userId,draft:payload});
    }
    return sendEmailFromIdentity({
    senderIdentityId: mailbox.identity.id,
    to: to.map((t) => t.email).join(', '),
    cc: cc.length ? cc.map((c) => c.email).join(', ') : null,
    bcc: bcc.length ? bcc.map((c) => c.email).join(', ') : null,
    subject,
    text: payload.text || null,
    html: bodyHtml,
    attachments: payload.attachments || null,
    replyToOverride: replyTo,
    fromDisplayNameOverride: fromDisplayName,
    source: 'manual',
    generatedByUserId: userId,
    // Shared messages stay in the conversation record, whose readers must have
    // access to every selected client. A legacy single-client log must not expose
    // a sibling's message through the originating client's record.
    clientId: clientFiling.clientIds.length === 1 ? clientFiling.clientIds[0] : null,
    templateType: payload.templateType || 'hub_email'
    });
  });
  assertOutboundEmailDelivered(sendResult);
  if (sendResult?.threadId) await CommunicationConversation.update(conv.id, { externalThreadId: sendResult.threadId });

  await CommunicationConversation.updateMessage(msgId, { sendStatus: 'sent', sentAt: new Date(), internetMessageId: sendResult.internetMessageId || sendResult.id });
  return {
    ...conv,
    id: conv.id,
    messageId: msgId,
    scheduled: false,
    sent: true
  };
}

function previewText(text) {
  return String(text || '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 240) || null;
}

async function replySmsConversation(conversationId, conv, payload, { userId, intentContext = null } = {}) {
  const text = String(payload.text || '').trim();
  if (!text) throw new Error('Message text is required');

  let { clientId, contactId, threadKey } = parseSmsConversationTarget(conv);
  if (!threadKey) throw Object.assign(new Error('This legacy SMS history has no verified phone pair. Start a new conversation.'), { status: 409 });
  if (!clientId && !contactId) {
    const links = await CommunicationConversation.listLinks(conversationId);
    const clientLink = links.find((l) => l.entity_type === 'client');
    if (clientLink) clientId = Number(clientLink.entity_id);
  }
  if (!clientId && !contactId) {
    throw new Error('Cannot determine SMS recipient for this conversation');
  }

  const result = await sendClinicalSms({
    userId,
    clientId,
    contactId,
    body: text,
    numberId: payload.numberId,
    threadKey,
    supportInbox: payload.supportInbox === true, intentContext
  });

  // The accepted SMS already has a durable message log. Updating its inbox
  // projection must not invite a resend when that local work fails.
  let projectionPending = result.projectionPending === true;
  try {
    await CommunicationConversation.update(conversationId, {
      lastMessageAt: new Date(),
      lastMessagePreview: previewText(text),
      status: payload.setStatus || 'waiting_on_them'
    });
    // sendClinicalSms already attempts to project the exact SMS thread; avoid
    // a second agency-wide SMS/call/voicemail scan in this reply path.
  } catch {
    projectionPending = true;
    console.warn('[unifiedInbox] accepted SMS projection needs review:', result.messageLog?.id || null);
  }
  return {
    sent: true, channel: 'sms', deliveryOutcome: 'accepted', projectionPending,
    messageLogId: result.messageLog?.id || null,
    clientId: result.clientId, contactId: result.contactId
  };
}
