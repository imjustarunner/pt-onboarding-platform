import { isStaffAccount as canUseStaffDrafts } from '../utils/staffEligibility.js';
import { captureReadEpoch, withReadEpoch, markUnreadEpoch, requireBodyReceiptEpoch } from '../services/conversaReadEpoch.service.js';
import { personalChatArchiveSql } from '../services/conversaChatArchive.service.js';
import { assertCompanyEventConversationMember, pruneUserCompanyEventConversations } from '../services/companyEventConversation.service.js';
import { chatUnreadPredicate } from '../services/conversaReadState.service.js';
import { familyMessageVisibilitySql, assertCanReadFamilySecureMessage, describeFamilySecureThread } from '../services/familySecureMessageAccess.service.js';
import {listMobileAgencies} from '../services/mobile/agencyScope.service.js';
import {linkedInternalOrganizationSql} from '../services/mobile/conversa.service.js';
import { requireCurrentChatAgencyAccess, requireCurrentChatThreadAccess, currentChatCollectionFilterSql } from '../services/chatResourceAccess.service.js';
import {mobileQaAgencyId,mobileQaScopeError} from '../services/mobile/qaConversaScope.service.js';
import { assertSecureAttachmentPath } from '../services/secureChatAttachment.service.js';
import { hasChatMessagesAnnouncementColumn, assertInternalChatAttachmentPath, chatAttachmentAccessFields } from '../utils/chatAttachmentPolicy.js';
import { ensureClientSecureConversation, resolveClientForSecureRecipients, refreshClientSecureAccess } from '../services/clientSecureConversation.service.js';
import { resolveSecureMessageClient, recordSecureMessageInChart } from '../services/secureMessageRecord.service.js';
import { defaultChatChannel, recordSecureMessageEvent, recordSecureThreadOpen } from '../services/secureMessageBoundary.service.js';
import pool from '../config/database.js';
import User from '../models/User.model.js';
import ClientGuardian from '../models/ClientGuardian.model.js';
import Notification from '../models/Notification.model.js';
import { decryptChatText, encryptChatText, encryptChatContent, readChatMessageContent, isChatEncryptionConfigured } from '../services/chatEncryption.service.js';
import { startAdhocTeamMeeting } from '../services/teamMeetingStart.service.js';
import { normalizeSecureMessageSubject } from '../services/secureMessageSubjects.service.js';

async function hasChatMessageEncryptionColumns() {
  try {
    const [rows] = await pool.execute(
      `SELECT 1 FROM information_schema.columns
       WHERE table_schema = DATABASE() AND table_name = 'chat_messages' AND column_name = 'body_ciphertext'
       LIMIT 1`
    );
    return rows?.length > 0;
  } catch {
    return false;
  }
}

async function hasChatMessagesSubjectColumn() {
  try {
    const [rows] = await pool.execute(`SELECT 1 FROM information_schema.columns
      WHERE table_schema = DATABASE() AND table_name = 'chat_messages' AND column_name = 'subject' LIMIT 1`);
    return rows?.length > 0;
  } catch { return false; }
}

async function hasChatMessagesTopicColumn() {
  try {
    const [rows] = await pool.execute(`SELECT 1 FROM information_schema.columns
      WHERE table_schema = DATABASE() AND table_name = 'chat_messages' AND column_name = 'topic_id' LIMIT 1`);
    return rows?.length > 0;
  } catch { return false; }
}

async function hasChatMessageAttachmentsTable() {
  try {
    const [rows] = await pool.execute(
      `SELECT 1 FROM information_schema.tables
       WHERE table_schema = DATABASE() AND table_name = 'chat_message_attachments'
       LIMIT 1`
    );
    return rows?.length > 0;
  } catch {
    return false;
  }
}

async function hasChatMessageReactionsTable() {
  try {
    const [rows] = await pool.execute(
      `SELECT 1 FROM information_schema.tables
       WHERE table_schema = DATABASE() AND table_name = 'chat_message_reactions'
       LIMIT 1`
    );
    return rows?.length > 0;
  } catch {
    return false;
  }
}

async function loadViewedMessageIds(messageIds, senderUserId) {
  if (!messageIds.length || !(await tableExists('chat_message_views'))) return new Set();
  const [views] = await pool.execute(
    `SELECT DISTINCT message_id FROM chat_message_views
     WHERE message_id IN (${messageIds.map(() => '?').join(',')}) AND user_id <> ?`,
    [...messageIds, senderUserId]
  );
  return new Set(views.map(view => Number(view.message_id)));
}

async function hasParentMessageColumn() {
  try {
    const [rows] = await pool.execute(
      `SELECT 1 FROM information_schema.columns
       WHERE table_schema = DATABASE() AND table_name = 'chat_messages' AND column_name = 'parent_message_id'
       LIMIT 1`
    );
    return rows?.length > 0;
  } catch {
    return false;
  }
}

async function hasChatMessageMentionsTable() {
  try {
    const [rows] = await pool.execute(
      `SELECT 1 FROM information_schema.tables
       WHERE table_schema = DATABASE() AND table_name = 'chat_message_mentions'
       LIMIT 1`
    );
    return rows?.length > 0;
  } catch {
    return false;
  }
}

function mobileInboxCutoff(req,params,dateColumn,idColumn){
  if(!req.quickView?.mobileDeviceSessionId || !req.query.beforeAt)return '';
  const date=new Date(req.query.beforeAt),id=Number(req.query.beforeId);
  if(!Number.isFinite(date.getTime()) || !Number.isSafeInteger(id) || id<=0)throw Object.assign(new Error('Invalid inbox cursor'),{status:400});
  params.push(date,date,id);return `AND (${dateColumn}<? OR (${dateColumn}=? AND ${idColumn}<?))`;
}

function mobileUnreadMessage(req,alias='m'){
  return chatUnreadPredicate({ messageAlias: alias, userId: req.user.id });
}

/** Resolve a parent id to the root message id (Slack-style: no nested trees). */
async function resolveRootMessageId(threadId, parentMessageId) {
  const pid = parseInt(parentMessageId, 10);
  if (!Number.isFinite(pid) || pid <= 0) return null;
  const [[msg]] = await pool.execute(
    `SELECT id, thread_id, parent_message_id
       FROM chat_messages
      WHERE id = ? AND thread_id = ?
      LIMIT 1`,
    [pid, threadId]
  );
  if (!msg) {
    const err = new Error('Parent message not found in this conversation');
    err.status = 400;
    throw err;
  }
  return msg.parent_message_id ? Number(msg.parent_message_id) : Number(msg.id);
}

/**
 * Parse @username and @First Last mentions against thread participants.
 * Returns unique user ids (excluding sender).
 */
function resolveMentionedUserIds(body, participants, senderUserId) {
  const text = String(body || '');
  if (!text.includes('@')) return [];
  const lower = text.toLowerCase();
  const hit = new Set();
  for (const p of participants || []) {
    const uid = Number(p.user_id || p.id);
    if (!uid || uid === Number(senderUserId)) continue;
    const username = String(p.username || '').trim();
    const first = String(p.first_name || '').trim();
    const last = String(p.last_name || '').trim();
    const full = `${first} ${last}`.trim();
    const candidates = [];
    if (username) candidates.push(`@${username.toLowerCase()}`);
    if (full) candidates.push(`@${full.toLowerCase()}`);
    if (first && !last) candidates.push(`@${first.toLowerCase()}`);
    for (const c of candidates) {
      if (!c || c === '@') continue;
      // Word-ish boundary: mention not followed by more name letters
      const idx = lower.indexOf(c);
      if (idx === -1) continue;
      const after = lower[idx + c.length];
      if (after && /[a-z0-9._-]/.test(after)) continue;
      hit.add(uid);
      break;
    }
  }
  return [...hit];
}

async function loadMentionsForMessages(messageIds) {
  const out = new Map();
  if (!messageIds.length) return out;
  if (!(await hasChatMessageMentionsTable())) return out;
  const placeholders = messageIds.map(() => '?').join(',');
  const [rows] = await pool.execute(
    `SELECT message_id, mentioned_user_id
       FROM chat_message_mentions
      WHERE message_id IN (${placeholders})`,
    messageIds
  );
  for (const r of rows || []) {
    const mid = Number(r.message_id);
    const arr = out.get(mid) || [];
    arr.push(Number(r.mentioned_user_id));
    out.set(mid, arr);
  }
  return out;
}

async function loadReplyCountsForRoots(rootIds, viewerUserId) {
  const out = new Map();
  if (!rootIds.length) return out;
  if (!(await hasParentMessageColumn())) return out;
  const placeholders = rootIds.map(() => '?').join(',');
  const [rows] = await pool.execute(
    `SELECT parent_message_id AS root_id, COUNT(*) AS c, MAX(m.created_at) AS last_reply_at
       FROM chat_messages m
      WHERE parent_message_id IN (${placeholders}) AND ${familyMessageVisibilitySql(viewerUserId)}
        AND NOT EXISTS(SELECT 1 FROM chat_message_deletes hidden
          WHERE hidden.message_id=m.id AND hidden.user_id=?)
      GROUP BY parent_message_id`,
    [...rootIds, viewerUserId]
  );
  for (const r of rows || []) {
    out.set(Number(r.root_id), { count: Number(r.c || 0), lastReplyAt: r.last_reply_at || null });
  }
  return out;
}

async function loadSubjectUnreadCounts(rootIds, viewerUserId) {
  const out = new Map();
  if (!rootIds.length) return out;
  const uid=Number(viewerUserId);
  const [rows]=await pool.execute(`SELECT COALESCE(m.parent_message_id,m.id) AS root_id,COUNT(*) AS unread_count
    FROM chat_messages m WHERE COALESCE(m.parent_message_id,m.id) IN (${rootIds.map(()=>'?').join(',')})
      AND m.sender_user_id<>? AND ${familyMessageVisibilitySql(uid)}
      AND NOT EXISTS(SELECT 1 FROM chat_message_deletes d WHERE d.message_id=m.id AND d.user_id=?)
      AND ${chatUnreadPredicate({ userId: uid })}
    GROUP BY COALESCE(m.parent_message_id,m.id)`,[...rootIds,uid,uid]);
  for(const row of rows)out.set(Number(row.root_id),Number(row.unread_count));
  return out;
}

async function insertMessageMentions(messageId, mentionedUserIds) {
  if (!mentionedUserIds?.length) return;
  if (!(await hasChatMessageMentionsTable())) return;
  const values = mentionedUserIds.map(() => '(?, ?)').join(',');
  const params = [];
  for (const uid of mentionedUserIds) {
    params.push(messageId, uid);
  }
  await pool.execute(
    `INSERT IGNORE INTO chat_message_mentions (message_id, mentioned_user_id) VALUES ${values}`,
    params
  );
}

const ATTACHMENT_KIND_WHITELIST = new Set(['image', 'gif', 'video', 'file']);

function normalizeIncomingAttachment(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const filePath = String(raw.filePath || raw.file_path || '').trim();
  if (!filePath || filePath.length > 512) return null;
  const mimeType = raw.mimeType || raw.mime_type || null;
  const kindRaw = String(raw.kind || raw.file_kind || 'file').toLowerCase();
  const kind = ATTACHMENT_KIND_WHITELIST.has(kindRaw) ? kindRaw : 'file';
  const width = Number.isFinite(Number(raw.width)) ? Number(raw.width) : null;
  const height = Number.isFinite(Number(raw.height)) ? Number(raw.height) : null;
  const byteSize = Number.isFinite(Number(raw.byteSize ?? raw.byte_size)) ? Number(raw.byteSize ?? raw.byte_size) : null;
  const originalFilename = raw.originalFilename || raw.original_filename || null;
  return { filePath, mimeType, kind, width, height, byteSize, originalFilename };
}

async function loadAttachmentsForMessages(messageIds, hasAnnouncementCol) {
  if (!messageIds.length) return new Map();
  if (!(await hasChatMessageAttachmentsTable())) return new Map();
  const placeholders = messageIds.map(() => '?').join(',');
  const [rows] = await pool.execute(
    `SELECT a.id, a.message_id, a.file_path, a.mime_type, a.file_kind, a.width, a.height, a.byte_size,
            a.original_filename, a.created_at, t.message_channel, ${hasAnnouncementCol ? 'm.announcement_id' : 'NULL AS announcement_id'}
       FROM chat_message_attachments a
       JOIN chat_messages m ON m.id=a.message_id JOIN chat_threads t ON t.id=m.thread_id
       WHERE a.message_id IN (${placeholders})
       ORDER BY a.id ASC`,
    messageIds
  );
  const out = new Map();
  for (const r of rows || []) {
    const arr = out.get(Number(r.message_id)) || [];
    arr.push({
      id: Number(r.id),
      file_path: r.file_path,
      ...chatAttachmentAccessFields(r),
      mime_type: r.mime_type || null,
      file_kind: r.file_kind || 'file',
      width: r.width != null ? Number(r.width) : null,
      height: r.height != null ? Number(r.height) : null,
      byte_size: r.byte_size != null ? Number(r.byte_size) : null,
      original_filename: r.original_filename || null,
      created_at: r.created_at
    });
    out.set(Number(r.message_id), arr);
  }
  return out;
}

async function loadReactionsForMessages(messageIds, viewerUserId) {
  if (!messageIds.length) return new Map();
  if (!(await hasChatMessageReactionsTable())) return new Map();
  const placeholders = messageIds.map(() => '?').join(',');
  const [rows] = await pool.execute(
    `SELECT r.message_id, r.reaction_code, r.user_id,
            u.first_name, u.last_name,
            ic.file_path AS icon_file_path
       FROM chat_message_reactions r
       JOIN users u ON u.id = r.user_id
       LEFT JOIN icons ic ON ic.id = r.reaction_icon_id
      WHERE r.message_id IN (${placeholders})
      ORDER BY r.created_at ASC`,
    messageIds
  );
  const baseUrl = String(process.env.BACKEND_PUBLIC_URL || process.env.BACKEND_URL || '').replace(/\/$/, '');
  const buckets = new Map(); // message_id -> Map(code -> { iconUrl, users[] })
  for (const r of rows || []) {
    const mid = Number(r.message_id);
    let perMsg = buckets.get(mid);
    if (!perMsg) { perMsg = new Map(); buckets.set(mid, perMsg); }
    let entry = perMsg.get(r.reaction_code);
    if (!entry) {
      entry = {
        iconUrl: r.icon_file_path ? `${baseUrl}/uploads/${r.icon_file_path}` : null,
        users: []
      };
      perMsg.set(r.reaction_code, entry);
    }
    entry.users.push({
      userId: Number(r.user_id),
      firstName: r.first_name,
      lastName: r.last_name
    });
  }
  const out = new Map();
  for (const [mid, perMsg] of buckets.entries()) {
    const arr = [];
    for (const [code, { iconUrl, users }] of perMsg.entries()) {
      arr.push({
        code,
        iconUrl,
        count: users.length,
        users,
        sampleUserNames: users.slice(0, 5).map((u) => `${u.firstName || ''} ${u.lastName || ''}`.trim()).filter(Boolean),
        mineActive: users.some((u) => Number(u.userId) === Number(viewerUserId))
      });
    }
    arr.sort((a, b) => b.count - a.count);
    out.set(mid, arr);
  }
  return out;
}

async function assertAgencyOrOrgAccess(reqUser, agencyId, organizationId = null) {
  return requireCurrentChatAgencyAccess(reqUser, agencyId, organizationId);
}

export async function assertThreadAccess(reqUserId, threadId, {requireActiveAgency=false}={}) {
  return requireCurrentChatThreadAccess(reqUserId, threadId, { requireActiveAgency });
}

async function otherUserAllowedInAgency(otherUserId, agencyId, organizationId = null) {
  const [inAgency] = await pool.execute(
    'SELECT 1 FROM user_agencies WHERE user_id = ? AND agency_id = ? LIMIT 1',
    [otherUserId, agencyId]
  );
  if (inAgency.length > 0) return true;
  const [onManagementTeam] = await pool.execute(
    'SELECT 1 FROM agency_management_team WHERE user_id = ? AND agency_id = ? AND is_active = TRUE LIMIT 1',
    [otherUserId, agencyId]
  );
  if (onManagementTeam.length > 0) return true;
  if (organizationId) {
    const [inChildOrg] = await pool.execute(
      'SELECT 1 FROM user_agencies WHERE user_id = ? AND agency_id = ? LIMIT 1',
      [otherUserId, organizationId]
    );
    if (inChildOrg.length > 0) return true;
  }
  return false;
}

async function userInAgency(userId, agencyId) {
  const uid = Number(userId);
  const aid = Number(agencyId);
  if (!uid || !aid) return false;
  const [rows] = await pool.execute(
    'SELECT 1 FROM user_agencies WHERE user_id = ? AND agency_id = ? LIMIT 1',
    [uid, aid]
  );
  if (rows?.length) return true;
  const [mgmt] = await pool.execute(
    'SELECT 1 FROM agency_management_team WHERE user_id = ? AND agency_id = ? AND is_active = TRUE LIMIT 1',
    [uid, aid]
  );
  return mgmt?.length > 0;
}

/**
 * Reuse an existing direct thread between two users when one already exists.
 * With an explicit compose scope, unread/recent activity ranks only threads
 * inside that organization and school scope.
 */
export async function findExistingDirectThreadBetweenUsers(
  meUserId,
  otherUserId,
  { requestedAgencyId = null, organizationId = null, messageChannel = null, strictAgencyId = null } = {}
) {
  const me = Number(meUserId);
  const other = Number(otherUserId);
  if (!me || !other || me === other) return null;
  messageChannel = messageChannel || await defaultChatChannel([me, other]);

  const [rows] = await pool.execute(
    `SELECT t.id AS thread_id,
            t.agency_id,
            t.organization_id,
            t.updated_at,
            (SELECT MAX(m.created_at) FROM chat_messages m WHERE m.thread_id = t.id AND ${familyMessageVisibilitySql(me)}) AS last_message_at,
            (
              SELECT COUNT(*) FROM chat_messages m2
              LEFT JOIN chat_thread_reads r ON r.thread_id = t.id AND r.user_id = ?
              WHERE m2.thread_id = t.id AND ${familyMessageVisibilitySql(me, 'm2')}
                AND m2.sender_user_id <> ?
                AND ${chatUnreadPredicate({ messageAlias: 'm2', readAlias: 'r', userId: me })}
                AND NOT EXISTS (
                  SELECT 1 FROM chat_message_deletes d
                  WHERE d.user_id = ? AND d.message_id = m2.id
                )
            ) AS unread_count
     FROM chat_threads t
     INNER JOIN chat_thread_participants p_me
       ON p_me.thread_id = t.id AND p_me.user_id = ?
     INNER JOIN chat_thread_participants p_other
       ON p_other.thread_id = t.id AND p_other.user_id = ?
     WHERE t.thread_type = 'direct' AND t.message_channel = ?
       AND (? <> 'secure' OR t.agency_id = ?)
       ${strictAgencyId?'AND t.agency_id = ? AND (t.organization_id <=> ?) AND (SELECT COUNT(*) FROM chat_thread_participants exact_members WHERE exact_members.thread_id=t.id)=2':''}
     GROUP BY t.id, t.agency_id, t.organization_id, t.updated_at`,
    [me, me, me, me, other, messageChannel, messageChannel, requestedAgencyId,...(strictAgencyId?[strictAgencyId, organizationId || null]:[])]
  );
  if (!rows?.length) return null;

  const reqAgency = Number(requestedAgencyId || 0);
  const reqOrg =
    organizationId != null && organizationId !== '' ? Number(organizationId) : null;

  const scored = (rows || []).map((r) => {
    const agencyId = Number(r.agency_id);
    const orgId = r.organization_id != null ? Number(r.organization_id) : null;
    const unread = Number(r.unread_count || 0);
    const lastAt = r.last_message_at || r.updated_at;
    let score = 0;
    if (reqOrg != null && orgId === reqOrg) score += 100000;
    score += unread * 1000;
    if (lastAt) score += 5000;
    if (reqAgency && agencyId === reqAgency) score += 200;
    if (reqOrg == null && orgId == null) score += 50;
    if (lastAt) score += new Date(lastAt).getTime() / 1e15;
    return {
      threadId: Number(r.thread_id),
      agencyId,
      organizationId: orgId,
      score
    };
  });

  scored.sort((a, b) => b.score - a.score);
  const best = scored[0];
  if (!best?.threadId) return null;
  return {
    threadId: best.threadId,
    agencyId: best.agencyId,
    organizationId: best.organizationId
  };
}

/** Validate the explicitly selected compose organization; never choose another. */
async function resolveDirectThreadAgencyId(
  meUserId,
  otherUserId,
  requestedAgencyId,
  organizationId = null,
  { viewerRole } = {}
) {
  const reqAgency = Number(requestedAgencyId || 0);
  if (!reqAgency || !otherUserId || !meUserId) return null;
  const isSuperAdmin = String(viewerRole || '').toLowerCase() === 'super_admin';

  if (await otherUserAllowedInAgency(otherUserId, reqAgency, organizationId)) {
    const meInAgency = isSuperAdmin || (await userInAgency(meUserId, reqAgency));
    // School staff are in the school org's user_agencies, not the parent agency.
    const meInOrg = organizationId ? (await userInAgency(meUserId, organizationId)) : false;
    if (meInAgency || meInOrg) {
      return reqAgency;
    }
  }

  return null;
}

async function guardianCanPostSkillBuilderEventChat(userId, companyEventId) {
  const uid = Number(userId);
  const eid = Number(companyEventId);
  if (!uid || !eid) return false;
  try {
    const linked = await ClientGuardian.listClientsForGuardian({ guardianUserId: uid });
    const allowed = new Set((linked || []).map((c) => Number(c.client_id)).filter((n) => n > 0));
    if (!allowed.size) return false;
    const ids = [...allowed];
    const ph = ids.map(() => '?').join(',');
    const [rows] = await pool.execute(
      `SELECT 1
       FROM skills_group_clients sgc
       INNER JOIN skills_groups sg ON sg.id = sgc.skills_group_id
       INNER JOIN clients c ON c.id = sgc.client_id AND c.agency_id = sg.agency_id AND c.skills = TRUE
       WHERE sg.company_event_id = ?
         AND sgc.client_id IN (${ph})
       LIMIT 1`,
      [eid, ...ids]
    );
    return !!rows?.[0];
  } catch {
    return false;
  }
}

async function assertUsersInAgency(agencyId, userIds) {
  const ids = [...new Set((userIds || []).map((x) => parseInt(x, 10)).filter((n) => Number.isFinite(n) && n > 0))];
  if (ids.length === 0) return [];
  const placeholders = ids.map(() => '?').join(',');
  const [rows] = await pool.execute(
    `SELECT user_id
     FROM user_agencies
     WHERE agency_id = ? AND user_id IN (${placeholders}) AND COALESCE(is_active,1)=1`,
    [agencyId, ...ids]
  );
  const ok = new Set((rows || []).map((r) => Number(r.user_id)));
  const {readAgencyAccess}=await import('../services/agencyAccessProfiles.service.js');
  for(const id of ids.filter(id=>!ok.has(id)))if(await readAgencyAccess(id,agencyId))ok.add(id);
  const missing = ids.filter((id) => !ok.has(id));
  if (missing.length) {
    const err = new Error('One or more users are not in the selected agency');
    err.status = 400;
    throw err;
  }
  return ids;
}

export async function findOrCreateDirectThread(agencyId, organizationId, userAId, userBId, messageChannel = null) {
  messageChannel = messageChannel || await defaultChatChannel([userAId, userBId]);
  if (messageChannel === 'secure') {
    const [schoolRows] = await pool.execute(
      `SELECT 1 FROM users WHERE id IN (?, ?) AND LOWER(role) = 'school_staff' LIMIT 1`,
      [userAId, userBId]
    );
    if (schoolRows.length) {
      throw Object.assign(new Error('Secure messages are not available to school staff'), { status: 403 });
    }
  }
  const clientId = await resolveClientForSecureRecipients({ agencyId, actorUserId: userAId, recipientUserId: userBId });
  if (clientId) {
    if (messageChannel !== 'secure') throw Object.assign(new Error('Client and guardian communication must use secure messages'), { status: 400 });
    const shared = await ensureClientSecureConversation({ clientId, actorUserId: userAId, agencyId });
    if (!shared.audienceUserIds.includes(Number(userBId))) throw Object.assign(new Error('Recipient does not have access to this client conversation'), { status: 403 });
    return shared.threadId;
  }

  if (Number(userAId) === Number(userBId)) {
    const err = new Error('Cannot create a chat with yourself');
    err.status = 400;
    throw err;
  }
  // Find a direct thread in this agency that has exactly these 2 participants.
  const [rows] = await pool.execute(
    `SELECT tp.thread_id
     FROM chat_threads t
     JOIN chat_thread_participants tp ON tp.thread_id = t.id
     WHERE t.agency_id = ?
       AND (t.organization_id <=> ?)
       AND t.thread_type = 'direct' AND t.message_channel = ?
       AND tp.user_id IN (?, ?)
       AND (SELECT COUNT(*) FROM chat_thread_participants all_members WHERE all_members.thread_id=t.id) = 2
     GROUP BY tp.thread_id
     HAVING COUNT(DISTINCT tp.user_id) = 2
     LIMIT 1`,
    [agencyId, organizationId || null, messageChannel, userAId, userBId]
  );
  if (rows.length) return rows[0].thread_id;

  const [ins] = await pool.execute(
    'INSERT INTO chat_threads (agency_id, organization_id, thread_type, message_channel) VALUES (?, ?, ?, ?)',
    [agencyId, organizationId || null, 'direct', messageChannel]
  );
  const threadId = ins.insertId;
  await pool.execute(
    'INSERT IGNORE INTO chat_thread_participants (thread_id, user_id) VALUES (?, ?), (?, ?)',
    [threadId, userAId, threadId, userBId]
  );
  return threadId;
}

export async function createGroupThreadInDb(agencyId, organizationId, participantUserIds) {
  const unique = [...new Set(participantUserIds.map((x) => Number(x)).filter((n) => Number.isFinite(n) && n > 0))];
  if (unique.length < 3) {
    const err = new Error('Group threads require at least 3 participants (including you)');
    err.status = 400;
    throw err;
  }

  const [ins] = await pool.execute(
    'INSERT INTO chat_threads (agency_id, organization_id, thread_type, message_channel) VALUES (?, ?, ?, ?)',
    [agencyId, organizationId || null, 'group', await defaultChatChannel(participantUserIds)]
  );
  const threadId = ins.insertId;

  const values = unique.map(() => '(?, ?)').join(',');
  const params = [];
  for (const uid of unique) {
    params.push(threadId, uid);
  }
  await pool.execute(
    `INSERT INTO chat_thread_participants (thread_id, user_id) VALUES ${values}`,
    params
  );

  return threadId;
}

async function hasChatThreadsTeamColumn() {
  try {
    const [rows] = await pool.execute(
      `SELECT 1 FROM information_schema.columns
       WHERE table_schema = DATABASE() AND table_name = 'chat_threads' AND column_name = 'team_id'
       LIMIT 1`
    );
    return rows?.length > 0;
  } catch {
    return false;
  }
}

/**
 * Find or lazily create the persistent team-wide chat thread for a given
 * (clubId, teamId). Adds all current team members + the team manager as
 * participants. Safe to call repeatedly - O(1) once the row exists.
 *
 * Returns { threadId, isNew, participantIds }.
 */
export async function getOrCreateTeamThread({ clubId, teamId }) {
  const club = Number(clubId);
  const tid = Number(teamId);
  if (!club || !tid) {
    const err = new Error('clubId and teamId are required');
    err.status = 400;
    throw err;
  }

  const hasTeamCol = await hasChatThreadsTeamColumn();
  if (!hasTeamCol) {
    const err = new Error('Team chat threads require migration 720');
    err.status = 500;
    throw err;
  }

  const [existing] = await pool.execute(
    `SELECT id FROM chat_threads
     WHERE agency_id = ? AND team_id = ? AND thread_type = 'team'
     LIMIT 1`,
    [club, tid]
  );

  let threadId;
  let isNew = false;
  if (existing?.length) {
    threadId = Number(existing[0].id);
  } else {
    const [ins] = await pool.execute(
      `INSERT INTO chat_threads (agency_id, organization_id, thread_type, team_id)
       VALUES (?, ?, 'team', ?)`,
      [club, null, tid]
    );
    threadId = Number(ins.insertId);
    isNew = true;
  }

  const [memberRows] = await pool.execute(
    `SELECT DISTINCT provider_user_id AS user_id
       FROM challenge_team_members
       WHERE team_id = ?
     UNION
     SELECT team_manager_user_id AS user_id
       FROM challenge_teams
       WHERE id = ? AND team_manager_user_id IS NOT NULL`,
    [tid, tid]
  );
  const participantIds = [...new Set((memberRows || []).map((r) => Number(r.user_id)).filter(Boolean))];
  if (participantIds.length) {
    const values = participantIds.map(() => '(?, ?)').join(',');
    const params = [];
    for (const uid of participantIds) {
      params.push(threadId, uid);
    }
    await pool.execute(
      `INSERT IGNORE INTO chat_thread_participants (thread_id, user_id) VALUES ${values}`,
      params
    );
  }

  return { threadId, isNew, participantIds };
}

/**
 * Find or lazily create the persistent club-wide chat thread for a given clubId.
 * Adds every user_agencies row for this club as a participant. Heavy clubs
 * (200+ members) are still cheap because participants are inserted with
 * INSERT IGNORE.
 *
 * Returns { threadId, isNew, participantIds }.
 */
export async function getOrCreateClubThread({ clubId }) {
  const club = Number(clubId);
  if (!club) {
    const err = new Error('clubId is required');
    err.status = 400;
    throw err;
  }

  const hasTeamCol = await hasChatThreadsTeamColumn();
  if (!hasTeamCol) {
    const err = new Error('Club chat threads require migration 720');
    err.status = 500;
    throw err;
  }

  const [existing] = await pool.execute(
    `SELECT id FROM chat_threads
     WHERE agency_id = ? AND team_id IS NULL AND thread_type = 'club'
     LIMIT 1`,
    [club]
  );

  let threadId;
  let isNew = false;
  if (existing?.length) {
    threadId = Number(existing[0].id);
  } else {
    const [ins] = await pool.execute(
      `INSERT INTO chat_threads (agency_id, organization_id, thread_type, team_id)
       VALUES (?, ?, 'club', NULL)`,
      [club, null]
    );
    threadId = Number(ins.insertId);
    isNew = true;
  }

  const [memberRows] = await pool.execute(
    `SELECT DISTINCT user_id FROM user_agencies WHERE agency_id = ?`,
    [club]
  );
  const participantIds = [...new Set((memberRows || []).map((r) => Number(r.user_id)).filter(Boolean))];
  if (participantIds.length) {
    // Batch insert in chunks of 200 to keep statement size reasonable.
    const CHUNK = 200;
    for (let i = 0; i < participantIds.length; i += CHUNK) {
      const chunk = participantIds.slice(i, i + CHUNK);
      const values = chunk.map(() => '(?, ?)').join(',');
      const params = [];
      for (const uid of chunk) {
        params.push(threadId, uid);
      }
      await pool.execute(
        `INSERT IGNORE INTO chat_thread_participants (thread_id, user_id) VALUES ${values}`,
        params
      );
    }
  }

  return { threadId, isNew, participantIds };
}

/**
 * Best-effort: ensure userId is a participant of the team thread for (clubId, teamId).
 * Used when someone joins / is added to a team after the thread already exists.
 */
export async function ensureUserInTeamThread({ clubId, teamId, userId }) {
  const club = Number(clubId);
  const tid = Number(teamId);
  const uid = Number(userId);
  if (!club || !tid || !uid) return;
  try {
    const hasTeamCol = await hasChatThreadsTeamColumn();
    if (!hasTeamCol) return;
    const [rows] = await pool.execute(
      `SELECT id FROM chat_threads
       WHERE agency_id = ? AND team_id = ? AND thread_type = 'team'
       LIMIT 1`,
      [club, tid]
    );
    const threadId = rows?.[0]?.id ? Number(rows[0].id) : null;
    if (!threadId) return;
    await pool.execute(
      `INSERT IGNORE INTO chat_thread_participants (thread_id, user_id) VALUES (?, ?)`,
      [threadId, uid]
    );
  } catch {
    // Best-effort; callers should never fail because of thread sync.
  }
}

/**
 * Best-effort: ensure userId is a participant of the club-wide thread for clubId.
 * Used when someone is added to a club after the thread already exists.
 */
export async function ensureUserInClubThread({ clubId, userId }) {
  const club = Number(clubId);
  const uid = Number(userId);
  if (!club || !uid) return;
  try {
    const hasTeamCol = await hasChatThreadsTeamColumn();
    if (!hasTeamCol) return;
    const [rows] = await pool.execute(
      `SELECT id FROM chat_threads
       WHERE agency_id = ? AND team_id IS NULL AND thread_type = 'club'
       LIMIT 1`,
      [club]
    );
    const threadId = rows?.[0]?.id ? Number(rows[0].id) : null;
    if (!threadId) return;
    await pool.execute(
      `INSERT IGNORE INTO chat_thread_participants (thread_id, user_id) VALUES (?, ?)`,
      [threadId, uid]
    );
  } catch {
    // Best-effort
  }
}

async function resolveActiveAgencyIdForOrg(orgId) {
  // Prefer organization_affiliations; fall back to legacy agency_schools.
  const [rows] = await pool.execute(
    `SELECT agency_id
     FROM organization_affiliations
     WHERE organization_id = ? AND is_active = TRUE
     ORDER BY updated_at DESC, id DESC
     LIMIT 1`,
    [orgId]
  );
  if (rows?.[0]?.agency_id) return Number(rows[0].agency_id);
  try {
    const [legacy] = await pool.execute(
      `SELECT agency_id
       FROM agency_schools
       WHERE school_organization_id = ? AND (is_active = TRUE OR is_active IS NULL)
       ORDER BY updated_at DESC, id DESC
       LIMIT 1`,
      [orgId]
    );
    return legacy?.[0]?.agency_id ? Number(legacy[0].agency_id) : null;
  } catch (e) {
    const msg = String(e?.message || '');
    const missing = msg.includes("doesn't exist") || msg.includes('ER_NO_SUCH_TABLE');
    if (missing) return null;
    throw e;
  }
}

async function chatCollectionScope(req, options = {}) {
  const strictAgencyId = mobileQaAgencyId(req) || req.auricwellPreview?.agencyId || null;
  return currentChatCollectionFilterSql(req.user.id, 't', {
    ...options, requireActiveAgency: Boolean(req.quickView?.mobileDeviceSessionId), strictAgencyId
  });
}

export const listMyThreads = async (req, res, next) => {
  try {
    await pruneUserCompanyEventConversations(req.user.id);
    const { refreshSharedChildMemberships } = await import('../services/guardianSharedMessages.service.js');
    if(!mobileQaAgencyId(req))await refreshSharedChildMemberships(req.user.id);
    const agencyId = req.query.agencyId ? parseInt(req.query.agencyId, 10) : null;

    const mobile = Boolean(req.quickView?.mobileDeviceSessionId);
    const userId = req.user.id;
    let agencyIds;
    if (agencyId) await assertAgencyOrOrgAccess(req.user, agencyId);
    if (mobile) {
      const current = await User.findById(userId, { raw: true });
      const { agencies } = await listMobileAgencies(current);
      agencyIds = agencies.map(a => Number(a.id)).filter(id => !agencyId || id === agencyId);
    } else if (agencyId) {
      agencyIds = [agencyId];
    } else if (req.user.role === 'super_admin') {
      const [agencies] = await pool.execute('SELECT id FROM agencies WHERE COALESCE(is_archived,0)=0');
      agencyIds = agencies.map(a => a.id);
    } else {
      agencyIds = (await User.getAgencies(userId) || []).map(a => a.id);
    }

    const linkedOrganizationAccess = mobile && !mobileQaAgencyId(req) && !agencyId
      ? linkedInternalOrganizationSql('tp.user_id')
      : null;
    if (!agencyIds.length && !linkedOrganizationAccess) return res.json([]);
    const ownerScope = agencyIds.length ? `t.agency_id IN (${agencyIds.map(() => '?').join(',')})` : '0=1';
    const organizationScope = linkedOrganizationAccess ? `OR ${linkedOrganizationAccess}` : '';
    const hasTeamCol = await hasChatThreadsTeamColumn();
    const teamCol = hasTeamCol ? ', t.team_id' : '';
    let channelCols = '';
    try {
      const [colCheck] = await pool.execute(
        `SELECT 1 FROM information_schema.columns
         WHERE table_schema = DATABASE() AND table_name = 'chat_threads' AND column_name = 'slug' LIMIT 1`
      );
      if (colCheck?.length) channelCols = ', t.name AS channel_name, t.slug AS channel_slug';
    } catch {
      /* ignore */
    }
    const previewEncryption=await hasChatMessageEncryptionColumns();
    const previewColumns=previewEncryption?', lm.body_ciphertext AS preview_ciphertext,lm.body_iv AS preview_iv,lm.body_auth_tag AS preview_tag,lm.encryption_key_id AS preview_key':'';
    const attachmentCountSql=await hasChatMessageAttachmentsTable()?'(SELECT COUNT(*) FROM chat_message_attachments attachment WHERE attachment.message_id=lm.id)':'0';
    const currentAccess = await chatCollectionScope(req, { scopeAgencyId: agencyId || null, includeCrossAgencyEvents: true });
    const [rows] = await pool.execute(
      `SELECT t.id AS thread_id,
              t.agency_id,
              a.name AS agency_name,a.slug AS agency_slug,a.logo_path AS agency_logo_path,
              t.organization_id,
              t.company_event_id,
              t.thread_type${teamCol}${channelCols},
              t.message_channel,
              t.client_id,
              (EXISTS(SELECT 1 FROM dependent_portal_threads dp WHERE dp.thread_id=t.id) OR EXISTS(SELECT 1 FROM dependent_private_conversations pc WHERE pc.thread_id=t.id)) AS personal_portal,
              t.updated_at,
              lm.id AS last_message_id${previewColumns},
              CASE WHEN t.message_channel = 'secure' THEN 'Secure message — open to read' ELSE lm.body END AS last_message_body,
              lm.created_at AS last_message_at,
              lm.sender_user_id AS last_message_sender_user_id,
              ${attachmentCountSql} AS last_message_attachment_count,
              r.last_read_message_id,
              COALESCE(r.forced_unread,0) AS forced_unread,
              EXISTS(SELECT 1 FROM chat_messages sent WHERE sent.thread_id=t.id AND ${familyMessageVisibilitySql(userId, 'sent')} AND sent.sender_user_id=${Number(userId)} AND (td.deleted_at IS NULL OR sent.created_at>td.deleted_at) AND NOT EXISTS(SELECT 1 FROM chat_message_deletes hidden WHERE hidden.message_id=sent.id AND hidden.user_id=${Number(userId)})) AS has_sent,
              td.deleted_at AS thread_deleted_at,
              ${personalChatArchiveSql({ userId })} AS is_personally_archived,
              (
                SELECT COUNT(*)
                FROM chat_messages m2
                WHERE m2.thread_id = t.id AND ${familyMessageVisibilitySql(userId, 'm2')}
                  AND ${chatUnreadPredicate({ messageAlias: 'm2', readAlias: 'r', userId })}
                  AND m2.sender_user_id <> ?
                  AND NOT EXISTS (
                    SELECT 1 FROM chat_message_deletes d2
                    WHERE d2.user_id = ? AND d2.message_id = m2.id
                  )
              ) AS unread_count
       FROM chat_threads t
       JOIN chat_thread_participants tp ON tp.thread_id = t.id AND tp.user_id = ?
       LEFT JOIN agencies a ON a.id = t.agency_id
       LEFT JOIN chat_thread_reads r ON r.thread_id = t.id AND r.user_id = ?
       LEFT JOIN chat_thread_deletes td ON td.thread_id = t.id AND td.user_id = ?
       LEFT JOIN chat_messages lm ON lm.id = (
         SELECT m.id
         FROM chat_messages m
         LEFT JOIN chat_message_deletes d ON d.message_id = m.id AND d.user_id = ?
         WHERE m.thread_id = t.id AND d.message_id IS NULL AND ${familyMessageVisibilitySql(userId)}
         ORDER BY m.id DESC
         LIMIT 1
       )
       WHERE (${ownerScope} OR (t.thread_type='group' AND t.company_event_id IS NOT NULL AND t.message_channel='internal') ${organizationScope})
         ${req.quickView && !req.quickView.mobileDeviceSessionId ? "AND t.message_channel = 'internal'" : ''}
         ${req.quickView?.mobileDeviceSessionId && req.user.role==='school_staff'?"AND t.message_channel='internal'":''}
         ${mobile?'AND a.is_active=1 AND COALESCE(a.is_archived,0)=0':''}
         AND ${currentAccess}
         ${req.query.archive === 'all' ? '' : req.query.archive === 'archived'
           ? `AND ${personalChatArchiveSql({ userId })}` : `AND NOT ${personalChatArchiveSql({ userId })}`}
         AND (td.deleted_at IS NULL OR (lm.created_at IS NOT NULL AND lm.created_at > td.deleted_at))
       ORDER BY t.updated_at DESC`,
      [userId, userId, userId, userId, userId, userId, ...agencyIds]
    );

    const visibleRows = [];
    for (const row of rows || []) {
      try { if (row.thread_type === 'group' && row.company_event_id) await assertCompanyEventConversationMember({ threadId: row.thread_id, userId }); if (row.client_id || row.personal_portal || row.thread_type === 'client_secure' || row.message_channel === 'secure') await refreshClientSecureAccess(row.thread_id, userId); visibleRows.push(row); }
      catch (e) { if (![403, 404].includes(e.status)) throw e; }
    }

    // Enrich with "other participant" for direct threads
    const threadIds = visibleRows.map((r) => r.thread_id);
    let participantsByThread = {};
    if (threadIds.length) {
      const placeholders2 = threadIds.map(() => '?').join(',');
      const [parts] = await pool.execute(
        `SELECT tp.thread_id, u.id AS user_id, u.first_name, u.last_name, u.email, u.role, u.profile_photo_path
         FROM chat_thread_participants tp
         JOIN users u ON u.id = tp.user_id
         WHERE tp.thread_id IN (${placeholders2})`,
        threadIds
      );
      participantsByThread = (parts || []).reduce((acc, p) => {
        acc[p.thread_id] = acc[p.thread_id] || [];
        acc[p.thread_id].push(p);
        return acc;
      }, {});
    }

    // For team / club threads, look up labels (team name or agency name).
    const teamThreadRows = hasTeamCol
      ? visibleRows.filter((r) => String(r.thread_type || '').toLowerCase() === 'team' && Number(r.team_id) > 0)
      : [];
    const clubThreadRows = visibleRows.filter((r) => String(r.thread_type || '').toLowerCase() === 'club');
    const teamLabelById = new Map();
    if (teamThreadRows.length) {
      const teamIds = [...new Set(teamThreadRows.map((r) => Number(r.team_id)).filter(Boolean))];
      const ph = teamIds.map(() => '?').join(',');
      const [trs] = await pool.execute(
        `SELECT t.id, t.team_name, t.learning_class_id, c.organization_id, c.class_name AS class_title
           FROM challenge_teams t
           LEFT JOIN learning_program_classes c ON c.id = t.learning_class_id
          WHERE t.id IN (${ph})`,
        teamIds
      );
      for (const tr of trs || []) {
        teamLabelById.set(Number(tr.id), {
          label: `${tr.team_name || 'Team'}`,
          season_id: tr.learning_class_id ? Number(tr.learning_class_id) : null,
          season_name: tr.class_title || null,
          club_id: tr.organization_id ? Number(tr.organization_id) : null
        });
      }
    }
    const clubLabelById = new Map();
    if (clubThreadRows.length) {
      const clubIds = [...new Set(clubThreadRows.map((r) => Number(r.agency_id)).filter(Boolean))];
      const ph = clubIds.map(() => '?').join(',');
      const [crs] = await pool.execute(
        `SELECT id, name FROM agencies WHERE id IN (${ph})`,
        clubIds
      );
      for (const cr of crs || []) {
        clubLabelById.set(Number(cr.id), { label: `${cr.name || 'Club'} — Everyone` });
      }
    }

    const eventThreadRows = visibleRows.filter(
      (r) => String(r.thread_type || '').toLowerCase() === 'skill_builders_event' && Number(r.company_event_id) > 0
    );
    const eventLabelById = new Map();
    if (eventThreadRows.length) {
      const eventIds = [...new Set(eventThreadRows.map((r) => Number(r.company_event_id)).filter(Boolean))];
      const ph = eventIds.map(() => '?').join(',');
      const [evs] = await pool.execute(`SELECT id, title FROM company_events WHERE id IN (${ph})`, eventIds);
      for (const ev of evs || []) {
        const title = String(ev.title || '').trim();
        eventLabelById.set(Number(ev.id), title || 'Event chat');
      }
    }

    const threads = visibleRows.map((r) => {
      let previewBody=r.last_message_body;
      if(r.message_channel!=='secure' && !previewBody && r.preview_ciphertext)try{previewBody=decryptChatText({ciphertextB64:r.preview_ciphertext,ivB64:r.preview_iv,authTagB64:r.preview_tag,keyId:r.preview_key || null});}catch{previewBody='Message unavailable';}
      const participants = participantsByThread[r.thread_id] || [];
      const others = participants.filter((p) => p.user_id !== userId);
      const other = others[0] || null;
      const tType = String(r.thread_type || 'direct').toLowerCase();
      let teamMeta = null;
      let label = null;
      if (tType === 'team' && hasTeamCol && Number(r.team_id) > 0) {
        teamMeta = teamLabelById.get(Number(r.team_id)) || null;
        label = teamMeta?.label || 'Team thread';
      } else if (tType === 'club') {
        const c = clubLabelById.get(Number(r.agency_id));
        label = c?.label || 'Club thread';
      } else if (tType === 'channel') {
        label = r.channel_name || r.channel_slug || 'Channel';
      } else if (tType === 'skill_builders_event') {
        const evId = Number(r.company_event_id || 0);
        label = (evId && eventLabelById.get(evId)) || 'Event chat';
      } else if (tType === 'group') {
        label = r.channel_name || 'Group chat';
      }
      const isDirect = tType === 'direct' || tType === 'client_secure';
      if (tType === 'client_secure') label = r.personal_portal ? 'Personal portal' : 'Shared care';
      return {
        thread_id: r.thread_id,
        is_personally_archived: !!Number(r.is_personally_archived),
        agency_id: r.agency_id,
        agency_name: r.agency_name || null,agency_slug:r.agency_slug,agency_logo_path:r.agency_logo_path,
        organization_id: r.organization_id || null,
        company_event_id: r.company_event_id || null,
        thread_type: tType, message_channel: r.message_channel, client_id: r.client_id || null,
        team_id: hasTeamCol ? (r.team_id || null) : null,
        thread_label: label,
        channel_name: r.channel_name || null,
        channel_slug: r.channel_slug || null,
        team_meta: teamMeta,
        updated_at: r.updated_at,
        unread_count: Number(r.unread_count || 0),has_sent:!!Number(r.has_sent),
        last_read_message_id: Number(r.last_read_message_id) || 0,
        forced_unread: !!Number(r.forced_unread),
        last_message: r.last_message_id
          ? {
              id: r.last_message_id,
              body: previewBody,
              created_at: r.last_message_at,
              sender_user_id: r.last_message_sender_user_id,
              attachment_count: Number(r.last_message_attachment_count) || 0
            }
          : null,
        participants: (others || []).map((p) => ({
          id: p.user_id,
          first_name: p.first_name,
          last_name: p.last_name,
          email: p.email,
          role: p.role,
          profile_photo_url: p.profile_photo_path || null
        })),
        other_participant:
          isDirect && other
            ? {
                id: other.user_id,
                first_name: other.first_name,
                last_name: other.last_name,
                email: other.email,
                role: other.role
              }
            : null
      };
    });

    res.json(threads);
  } catch (e) {
    next(e);
  }
};

export const createOrGetDirectThread = async (req, res, next) => {
  try {
    const agencyId = Number(req.body.agencyId);
    const otherUserId = Number(req.body.otherUserId);
    const organizationId = req.body.organizationId == null || req.body.organizationId === '' ? null : Number(req.body.organizationId);
    if (![agencyId, otherUserId].every(id => Number.isSafeInteger(id) && id > 0)
      || (organizationId != null && (!Number.isSafeInteger(organizationId) || organizationId < 1))) {
      return res.status(400).json({ error: { message: 'agencyId and otherUserId are required' } });
    }
    if (mobileQaAgencyId(req) && agencyId !== mobileQaAgencyId(req)) throw mobileQaScopeError();
    // Allow org-scoped chat creation for school portal users who have org access
    // (even if they are not directly in the agency), but require the org to be affiliated to the agency.
    if (organizationId) {
      const active = await resolveActiveAgencyIdForOrg(organizationId);
      if (active && Number(active) !== Number(agencyId)) {
        return res.status(400).json({ error: { message: 'organizationId is not affiliated to this agency' } });
      }
    }

    const sharedClientId = await resolveClientForSecureRecipients({ agencyId, actorUserId: req.user.id, recipientUserId: otherUserId, clientId: req.body.clientId });
    if (sharedClientId) {
      const shared = await ensureClientSecureConversation({ clientId: sharedClientId, actorUserId: req.user.id, agencyId });
      if (!shared.audienceUserIds.includes(otherUserId)) return res.status(403).json({ error: { message: 'Recipient does not have access to this client conversation' } });
      return res.status(201).json({ threadId: shared.threadId, agencyId, clientId: sharedClientId, messageChannel: 'secure' });
    }

    await assertAgencyOrOrgAccess(req.user, agencyId, organizationId);
    const me = req.user.id;
    if (me === otherUserId) {
      return res.status(400).json({ error: { message: 'Cannot create a chat with yourself' } });
    }

    const existing = await findExistingDirectThreadBetweenUsers(me, otherUserId, {
      requestedAgencyId: agencyId,
      organizationId,
      strictAgencyId: agencyId
    });
    if (existing?.threadId) {
      if(mobileQaAgencyId(req)&&Number(existing.agencyId)!==mobileQaAgencyId(req))throw mobileQaScopeError();
      await assertAgencyOrOrgAccess(req.user, existing.agencyId, existing.organizationId);
      try {
        await pool.execute('DELETE FROM chat_thread_deletes WHERE thread_id = ? AND user_id = ?', [
          existing.threadId,
          me
        ]);
      } catch {
        // ignore
      }
      return res.status(201).json({
        threadId: existing.threadId,
        agencyId: existing.agencyId,
        organizationId: existing.organizationId
      });
    }

    let resolvedAgencyId = await resolveDirectThreadAgencyId(me, otherUserId, agencyId, organizationId, {
      viewerRole: req.user?.role
    });
    if(mobileQaAgencyId(req)&&Number(resolvedAgencyId)!==mobileQaAgencyId(req))throw mobileQaScopeError();
    let allowed = !!resolvedAgencyId;

    // Provider/staff ↔ guardian: allow when the other user is a guardian linked to a client
    // assigned to the actor (or actor is agency admin).
    if (!allowed) {
      try {
        const [[otherUser]] = await pool.execute(
          `SELECT role FROM users WHERE id = ? LIMIT 1`,
          [otherUserId]
        );
        const otherRole = String(otherUser?.role || '').toLowerCase();
        const myRole = String(req.user?.role || '').toLowerCase();
        if (otherRole === 'client_guardian') {
          const [linkRows] = await pool.execute(
            `SELECT 1
             FROM client_guardians cg
             INNER JOIN clients c ON c.id = cg.client_id
             WHERE cg.guardian_user_id = ?
               AND cg.access_enabled = 1
               AND c.agency_id = ?
               AND (
                 c.provider_id = ?
                 OR EXISTS (
                   SELECT 1 FROM client_provider_assignments cpa
                   WHERE cpa.client_id = c.id
                     AND cpa.provider_user_id = ?
                     AND cpa.is_active = TRUE
                 )
                 OR ? IN ('admin', 'super_admin', 'support', 'clinical_practice_assistant', 'staff')
               )
             LIMIT 1`,
            [otherUserId, agencyId, me, me, myRole]
          );
          allowed = (linkRows || []).length > 0;
          if (allowed) resolvedAgencyId = agencyId;
        }
      } catch {
        allowed = false;
      }
    }
    if (!allowed || !resolvedAgencyId) {
      return res.status(400).json({ error: { message: 'User is not in the selected agency' } });
    }

    await assertAgencyOrOrgAccess(req.user, resolvedAgencyId, organizationId);

    const threadId = await findOrCreateDirectThread(resolvedAgencyId, organizationId, me, otherUserId);
    // If the user previously deleted/hid this thread, reopen it.
    try {
      await pool.execute('DELETE FROM chat_thread_deletes WHERE thread_id = ? AND user_id = ?', [threadId, me]);
    } catch {
      // ignore (table may not exist yet in some envs)
    }
    res.status(201).json({
      threadId,
      agencyId: resolvedAgencyId,
      organizationId: organizationId || null
    });
  } catch (e) {
    next(e);
  }
};

export const createGroupThread = async (req, res, next) => {
  try {
    const agencyId = req.body.agencyId ? parseInt(req.body.agencyId, 10) : null;
    const organizationId = req.body.organizationId ? parseInt(req.body.organizationId, 10) : null;
    const raw = req.body?.userIds ?? req.body?.participantUserIds ?? [];
    if (!agencyId || !Array.isArray(raw)) {
      return res.status(400).json({ error: { message: 'agencyId and userIds are required' } });
    }

    // Allow org-scoped group creation (same guard as direct threads)
    if (organizationId) {
      const active = await resolveActiveAgencyIdForOrg(organizationId);
      if (active && Number(active) !== Number(agencyId)) {
        return res.status(400).json({ error: { message: 'organizationId is not affiliated to this agency' } });
      }
    }
    await assertAgencyOrOrgAccess(req.user, agencyId, organizationId);

    const me = Number(req.user.id);
    const others = [...new Set(raw.map((x) => parseInt(x, 10)).filter((n) => Number.isFinite(n) && n > 0 && n !== me))];
    if (others.length < 2) {
      return res.status(400).json({ error: { message: 'Select at least 2 other users to start a group' } });
    }
    if (others.length > 30) {
      return res.status(400).json({ error: { message: 'Group size is too large' } });
    }

    // Ensure ALL participants are in the agency (including me).
    await assertUsersInAgency(agencyId, [me, ...others]);

    const threadId = await createGroupThreadInDb(agencyId, organizationId, [me, ...others]);
    const groupName = String(req.body.name || '').trim().slice(0, 160);
    if (groupName) await pool.execute('UPDATE chat_threads SET name=? WHERE id=?', [groupName, threadId]);

    // If the creator previously deleted/hid this thread (unlikely on create), ensure it is visible.
    try {
      await pool.execute('DELETE FROM chat_thread_deletes WHERE thread_id = ? AND user_id = ?', [threadId, me]);
    } catch {
      // ignore
    }

    res.status(201).json({ threadId });
  } catch (e) {
    next(e);
  }
};

export const deleteThreadForMe = async (req, res, next) => {
  try {
    const threadId = parseInt(req.params.threadId, 10);
    if (!threadId) return res.status(400).json({ error: { message: 'threadId is required' } });
    await assertThreadAccess(req.user.id, threadId,{requireActiveAgency:!!req.quickView?.mobileDeviceSessionId});


    await pool.execute(
      `INSERT INTO chat_thread_deletes (thread_id, user_id, deleted_at)
       VALUES (?, ?, NOW())
       ON DUPLICATE KEY UPDATE deleted_at = NOW()`,
      [threadId, req.user.id]
    );

    res.json({ ok: true });
  } catch (e) {
    next(e);
  }
};

export const listMessages = async (req, res, next) => {
  try {
    if (['client_guardian','client'].includes(String(req.user?.role))) { const {requireGuardianThreadDisclosure}=await import('../services/guardianClinicalAccess.service.js'); await requireGuardianThreadDisclosure(req.user.id,Number(req.params.threadId)); }

    const threadId = parseInt(req.params.threadId, 10);
    if (!threadId) return res.status(400).json({ error: { message: 'threadId is required' } });
    await assertThreadAccess(req.user.id, threadId,{requireActiveAgency:!!req.quickView?.mobileDeviceSessionId});
    const summaryOnly = req.secureSubjectSummaryOnly === true;
    const selectedMessageId = req.query.messageId == null ? null : Number(req.query.messageId);
    const selectedReplyId = req.query.replyMessageId == null ? null : Number(req.query.replyMessageId);
    const exactReplyParentId = req.query.parentMessageId == null ? null : Number(req.query.parentMessageId);
    if ((selectedMessageId != null && (!Number.isSafeInteger(selectedMessageId) || selectedMessageId <= 0 || req.query.parentMessageId != null || req.query.beforeId != null)) ||
        (selectedReplyId != null && (!Number.isSafeInteger(selectedReplyId) || selectedReplyId <= 0 || !Number.isSafeInteger(exactReplyParentId) || exactReplyParentId <= 0 || selectedMessageId != null || req.query.beforeId != null)) ||
        (summaryOnly && (selectedMessageId != null || selectedReplyId != null || req.query.parentMessageId != null))) {
      return res.status(400).json({ error: { message: 'Invalid secure subject selection' } });
    }
    if (selectedMessageId != null) await assertCanReadFamilySecureMessage({ userId: req.user.id, messageId: selectedMessageId, threadId });
    if (selectedReplyId != null) await assertCanReadFamilySecureMessage({ userId: req.user.id, messageId: selectedReplyId, threadId });
    let summaryThread = null;
    if (summaryOnly) {
      const [[thread]] = await pool.execute('SELECT agency_id,message_channel FROM chat_threads WHERE id=?', [threadId]);
      if (thread?.message_channel !== 'secure') return res.status(400).json({ error: { message: 'Subject summaries require a secure conversation' } });
      summaryThread = thread;
    }
    if (String(req.user?.role || '').toLowerCase() === 'school_staff') {
      const [[channelRow]] = await pool.execute('SELECT message_channel FROM chat_threads WHERE id = ?', [threadId]);
      if (channelRow?.message_channel === 'secure') {
        return res.status(403).json({ error: { message: 'Secure messages are not available to school staff' } });
      }
    }

    const readEpoch = await captureReadEpoch(req.user.id);
    res.set?.('X-Conversa-Read-Epoch', readEpoch);
    const exposedHeaders = res.get?.('Access-Control-Expose-Headers');
    res.set?.('Access-Control-Expose-Headers', [exposedHeaders, 'X-Conversa-Read-Epoch'].filter(Boolean).join(', '));

    // Read receipts (direct threads): determine what the other participant has read.
    // For now, we support "read by other" by using the max last_read_message_id among all other participants.
    let otherLastReadMessageId = null;
    try {
      const [parts] = await pool.execute(
        'SELECT user_id FROM chat_thread_participants WHERE thread_id = ? AND user_id <> ?',
        [threadId, req.user.id]
      );
      const otherIds = (parts || []).map((p) => Number(p.user_id)).filter(Boolean);
      if (otherIds.length) {
        const placeholders = otherIds.map(() => '?').join(',');
        const [reads] = await pool.execute(
          `SELECT last_read_message_id
           FROM chat_thread_reads
           WHERE thread_id = ? AND user_id IN (${placeholders})`,
          [threadId, ...otherIds]
        );
        for (const r of reads || []) {
          const v = r?.last_read_message_id ? Number(r.last_read_message_id) : null;
          if (!v) continue;
          if (!otherLastReadMessageId || v > otherLastReadMessageId) otherLastReadMessageId = v;
        }
      }
    } catch {
      // Best-effort; do not fail message loading if receipts can't be computed.
      otherLastReadMessageId = null;
    }

    // NOTE: Some MySQL/CloudSQL setups reject prepared-statement params for LIMIT,
    // yielding "Incorrect arguments to mysqld_stmt_execute". We inline a validated integer.
    const parsed = req.query.limit ? parseInt(req.query.limit, 10) : null;
    const limit = Number.isFinite(parsed) ? Math.min(Math.max(parsed, 1), 200) : 60;
    const hasEncryptionCols = await hasChatMessageEncryptionColumns();
    const hasAnnouncementCol = await hasChatMessagesAnnouncementColumn(pool);
    const hasParentCol = await hasParentMessageColumn();
    const subjectCol = await hasChatMessagesSubjectColumn() ? ', m.subject' : ', NULL AS subject';
    const topicCol = await hasChatMessagesTopicColumn() ? ', m.topic_id' : ', NULL AS topic_id';
    const parentMessageIdQ = selectedReplyId != null ? exactReplyParentId : req.query.parentMessageId
      ? parseInt(req.query.parentMessageId, 10)
      : null;
    const encCols = hasEncryptionCols
      ? ', m.body_ciphertext, m.body_iv, m.body_auth_tag, m.encryption_key_id'
      : '';
    const annCol = hasAnnouncementCol ? ', m.announcement_id' : '';
    const parentCol = hasParentCol ? ', m.parent_message_id' : '';
    let parentClause = '';
    const sqlParams = [req.user.id, threadId];
    if (hasParentCol) {
      if (Number.isFinite(parentMessageIdQ) && parentMessageIdQ > 0) {
        await assertCanReadFamilySecureMessage({userId:req.user.id,messageId:parentMessageIdQ,threadId});
        parentClause = 'AND m.parent_message_id = ?';
        sqlParams.push(parentMessageIdQ);
      } else {
        // Main timeline: root messages only (replies load via parentMessageId).
        parentClause = 'AND m.parent_message_id IS NULL';
      }
    }
    const beforeId = req.query.beforeId == null ? null : Number(req.query.beforeId);
    if (beforeId != null && (!Number.isSafeInteger(beforeId) || beforeId <= 0)) return res.status(400).json({ error: { message: 'Invalid history cursor' } });
    if (beforeId) { parentClause += ' AND m.id < ?'; sqlParams.push(beforeId); }
    if (selectedMessageId != null) { parentClause += ' AND m.id = ?'; sqlParams.push(selectedMessageId); }
    if (selectedReplyId != null) { parentClause += ' AND m.id = ?'; sqlParams.push(selectedReplyId); }
    const [rows] = await pool.execute(
      `SELECT m.id, m.thread_id, m.sender_user_id, m.body${subjectCol}${topicCol}${encCols}${annCol}${parentCol}, m.created_at,
              u.first_name AS sender_first_name, u.last_name AS sender_last_name,
              u.profile_photo_path AS sender_profile_photo_path
       FROM chat_messages m
       JOIN users u ON u.id = m.sender_user_id
       LEFT JOIN chat_message_deletes d ON d.message_id = m.id AND d.user_id = ?
       WHERE m.thread_id = ?
         AND d.message_id IS NULL AND ${familyMessageVisibilitySql(req.user.id)}
         ${parentClause}
       ORDER BY m.id DESC
       LIMIT ${limit}`,
      sqlParams
    );
    const ordered = (rows || []).reverse();
    if ((selectedMessageId != null || selectedReplyId != null) && !ordered.length) return res.status(404).json({ error: { message: 'Secure message not found in this subject' } });
    if(req.quickView?.mobileDeviceSessionId && parentMessageIdQ && selectedReplyId == null){
      const [parents]=await pool.execute(`SELECT m.id,m.thread_id,m.sender_user_id,m.body${subjectCol}${topicCol}${encCols}${parentCol},m.created_at,u.first_name AS sender_first_name,u.last_name AS sender_last_name,u.profile_photo_path AS sender_profile_photo_path
        FROM chat_messages m JOIN users u ON u.id=m.sender_user_id WHERE m.id=? AND m.thread_id=? AND m.parent_message_id IS NULL AND ${familyMessageVisibilitySql(req.user.id)} AND NOT EXISTS(SELECT 1 FROM chat_message_deletes d WHERE d.message_id=m.id AND d.user_id=?)`,[parentMessageIdQ,threadId,req.user.id]);
      if(!parents.length)return res.status(404).json({error:{message:'The original message is unavailable.'}});
      ordered.unshift(parents[0]);
    }
    const me = Number(req.user.id);
    const messageIds = ordered.map((m) => Number(m.id)).filter(Boolean);
    const [attachmentsByMessage, reactionsByMessage, mentionsByMessage, replyCounts, viewedMessageIds] =
      await Promise.all([
        summaryOnly ? Promise.resolve(new Map()) : loadAttachmentsForMessages(messageIds, hasAnnouncementCol),
        summaryOnly ? Promise.resolve(new Map()) : loadReactionsForMessages(messageIds, me),
        summaryOnly ? Promise.resolve(new Map()) : loadMentionsForMessages(messageIds),
        // Reply counts only meaningful for root timeline
        !parentMessageIdQ ? loadReplyCountsForRoots(messageIds, me) : Promise.resolve(new Map()),
        loadViewedMessageIds(messageIds, me)
      ]);
    const subjectUnreadCounts = !parentMessageIdQ && summaryOnly ? await loadSubjectUnreadCounts(messageIds, me) : new Map();
    const latestReplies=new Map();
    if(!summaryOnly && req.quickView?.mobileDeviceSessionId && !parentMessageIdQ && messageIds.length && hasParentCol){
      const [previews]=await pool.execute(`SELECT m.id,m.parent_message_id,m.body${encCols},m.sender_user_id,m.created_at,u.first_name AS sender_first_name,u.last_name AS sender_last_name,u.profile_photo_path AS sender_profile_photo_path
        FROM chat_messages m JOIN users u ON u.id=m.sender_user_id WHERE ${familyMessageVisibilitySql(me)} AND m.parent_message_id IN(${messageIds.map(()=>'?').join(',')})
        AND m.id=(SELECT MAX(latest.id) FROM chat_messages latest WHERE latest.parent_message_id=m.parent_message_id AND ${familyMessageVisibilitySql(me, 'latest')} AND NOT EXISTS(SELECT 1 FROM chat_message_deletes d WHERE d.message_id=latest.id AND d.user_id=?))`,[...messageIds,me]);
      for(const reply of previews){let body=reply.body;if(!body && reply.body_ciphertext)try{body=decryptChatText({ciphertextB64:reply.body_ciphertext,ivB64:reply.body_iv,authTagB64:reply.body_auth_tag,keyId:reply.encryption_key_id || null});}catch{body='Message unavailable';}
        latestReplies.set(Number(reply.parent_message_id),{id:reply.id,body:body || '',sender_user_id:reply.sender_user_id,sender_first_name:reply.sender_first_name,sender_last_name:reply.sender_last_name,created_at:reply.created_at});}
    }
    const enriched = ordered.map((m) => {
      const id = m?.id ? Number(m.id) : null;
      const isMine = Number(m?.sender_user_id) === me;
      const isReadByOther = !!(isMine && id && (viewedMessageIds.has(id) || (otherLastReadMessageId && id <= otherLastReadMessageId)));
      let content;
      try { content = readChatMessageContent(m); }
      catch { content = { body: '[Unable to decrypt message]', subject: null }; }
      const attachments = attachmentsByMessage.get(Number(m?.id)) || [];
      const reactions = reactionsByMessage.get(Number(m?.id)) || [];
      const mentioned = mentionsByMessage.get(Number(m?.id)) || [];
      const safeSummary = { id: m.id, thread_id: m.thread_id, sender_user_id: m.sender_user_id, created_at: m.created_at,
        sender_first_name: m.sender_first_name, sender_last_name: m.sender_last_name, sender_profile_photo_path: m.sender_profile_photo_path, topic_id: m.topic_id || null };
      return {
        ...(summaryOnly ? safeSummary : m),
        body: summaryOnly ? '' : content.body || '',
        subject: content.subject,
        parent_message_id: m.parent_message_id != null ? Number(m.parent_message_id) : null,
        reply_count: replyCounts.get(Number(m?.id))?.count || 0,
        unread_count: subjectUnreadCounts.get(Number(m.id)) || 0,
        last_reply_at: replyCounts.get(Number(m?.id))?.lastReplyAt || null,
        ...(req.quickView?.mobileDeviceSessionId?{latest_reply:latestReplies.get(Number(m.id)) || null}:{}),
        mentioned_user_ids: mentioned,
        is_read_by_other: isReadByOther,
        attachments,
        reactions
      };
    });
    const messageChannel = summaryOnly ? 'secure' : await recordSecureThreadOpen({ threadId, userId: req.user.id, messageIds:[...messageIds,...[...latestReplies.values()].map(r=>Number(r.id))], req });
    if (summaryOnly) await recordSecureMessageEvent({ agencyId: summaryThread.agency_id, threadId, userId: req.user.id, eventType: 'subject_list_viewed', req });
    res.set?.('X-Message-Channel', messageChannel);
    // Advertise only after explicit rollout approval and key readiness. Older
    // paired backends do not advertise this capability.
    if (messageChannel === 'internal' && canUseStaffDrafts(req.user) && process.env.CONVERSA_NATIVE_DRAFTS_ENABLED === 'true' && !req.quickView && !req.guardianPreviewMode) {
      // A temporarily missing key must not make an enabled service look like a
      // legacy backend. The paired composer must still check the review fence.
      res.set?.('X-Conversa-Native-Drafts', isChatEncryptionConfigured() ? '1' : 'unavailable');
    }
    res.set?.('Cache-Control', 'no-store');
    const visible = ['client','client_guardian'].includes(req.user?.role)
      ? await (await import('../services/guardianContactSharing.service.js')).redactGuardianThreadAuthors(threadId,req.user.id,enriched)
      : enriched;
    const result=visible.map((message)=>({...message,message_channel:messageChannel}));
    if(req.quickView?.mobileDeviceSessionId){
      const [[first]]=await pool.execute(`SELECT COALESCE(m.parent_message_id,m.id) AS id FROM chat_messages m LEFT JOIN chat_thread_reads r ON r.thread_id=m.thread_id AND r.user_id=? WHERE m.thread_id=? AND ${familyMessageVisibilitySql(me)} AND ${chatUnreadPredicate({ userId: me, readAlias: 'r' })}
        AND NOT EXISTS(SELECT 1 FROM chat_message_deletes d WHERE d.message_id=m.id AND d.user_id=?) ORDER BY m.id LIMIT 1`,[me,threadId,me]);
      return res.json({messages:result,hasOlder:rows.length===limit,firstUnreadId:first?.id || null});
    }
    res.json(result);
  } catch (e) {
    next(e);
  }
};

export const sendMessage = async (req, res, next) => {
  try {
    if (['client_guardian','client'].includes(String(req.user?.role))) { const {requireGuardianThreadDisclosure}=await import('../services/guardianClinicalAccess.service.js'); await requireGuardianThreadDisclosure(req.user.id,Number(req.params.threadId)); }

    const threadId = parseInt(req.params.threadId, 10);
    const body = (req.body?.body || '').trim();
    const incomingAttachments = Array.isArray(req.body?.attachments)
      ? req.body.attachments.map(normalizeIncomingAttachment).filter(Boolean).slice(0, 10)
      : [];
    if (!threadId) return res.status(400).json({ error: { message: 'threadId is required' } });
    if (!body && incomingAttachments.length === 0) {
      return res.status(400).json({ error: { message: 'body or attachments required' } });
    }
    const { assertSharedGuardianSend } = await import('../services/guardianSharedMessages.service.js');
    await assertSharedGuardianSend(req.user.id, threadId,{expectedRecipientUserIds:req.body?.expectedRecipientUserIds});
    await assertThreadAccess(req.user.id, threadId,{requireActiveAgency:!!req.quickView?.mobileDeviceSessionId});
    const { assertManagedChatPost } = await import('../services/managedWorkspaceGroupAccess.service.js');
    await assertManagedChatPost(threadId, req.user.id);

    // Resolve agency + participants
    const [[t]] = await pool.execute(
      'SELECT id, agency_id, organization_id, company_event_id, thread_type, message_channel, client_id FROM chat_threads WHERE id = ?',
      [threadId]
    );
    if (!t) return res.status(404).json({ error: { message: 'Thread not found' } });
    const agencyId = t.agency_id;
    const isSecureMessage = t.message_channel === 'secure';
    if (req.body?.method && ['secure', 'internal'].includes(req.body.method) && req.body.method !== t.message_channel) {
      return res.status(409).json({ error: { message: 'Message channel does not match this conversation' } });
    }
    const roleNorm = String(req.user?.role || '').toLowerCase();
    const [clientParticipants] = await pool.execute(`SELECT 1 FROM chat_thread_participants p JOIN users u ON u.id = p.user_id WHERE p.thread_id = ? AND LOWER(u.role) IN ('client', 'client_guardian') LIMIT 1`, [threadId]);
    if (roleNorm === 'school_staff' && isSecureMessage) {
      return res.status(403).json({ error: { message: 'Secure messages are not available to school staff' } });
    }
    if (!isSecureMessage && (['client', 'client_guardian'].includes(roleNorm) || clientParticipants.length)) {
      return res.status(409).json({ error: { message: 'Clients and guardians can only use secure messages inside the app' } });
    }
    if (clientParticipants.length && t.thread_type !== 'client_secure') {
      return res.status(409).json({ error: { message: 'Open the client’s shared secure conversation to message guardians and the care team together' } });
    }
    for (const attachment of incomingAttachments) {
      if (isSecureMessage) assertSecureAttachmentPath(attachment.filePath, threadId, req.user.id);
      else assertInternalChatAttachmentPath(attachment.filePath, threadId, req.user.id);
    }
    const recordClientId = isSecureMessage ? await resolveSecureMessageClient({ agencyId, threadId, clientId: t.client_id || req.body?.clientId }) : null;
    const evId = t.company_event_id ? Number(t.company_event_id) : null;
    const isSbEventThread =
      String(t.thread_type || '').toLowerCase() === 'skill_builders_event' && evId && Number.isFinite(evId) && evId > 0;
    if (roleNorm === 'client_guardian' && isSbEventThread) {
      const okG = await guardianCanPostSkillBuilderEventChat(req.user.id, evId);
      if (!okG) {
        return res.status(403).json({ error: { message: 'Access denied to this chat' } });
      }
    } else if (t.thread_type !== 'client_secure' && !await assertCompanyEventConversationMember({ threadId, userId: req.user.id })) {
      await assertAgencyOrOrgAccess(req.user, agencyId, t.organization_id || null);
    }

    const hasParentCol = await hasParentMessageColumn();
    let rootParentId = null;
    if (hasParentCol && (req.body?.parentMessageId != null || req.body?.parent_message_id != null)) {
      rootParentId = await resolveRootMessageId(
        threadId,
        req.body?.parentMessageId ?? req.body?.parent_message_id
      );
      const {assertCanReadFamilySecureMessage}=await import('../services/familySecureMessageAccess.service.js');
      if(rootParentId)await assertCanReadFamilySecureMessage({userId:req.user.id,messageId:rootParentId});
    }

    const hasEncCols = await hasChatMessageEncryptionColumns();
    // Already-accepted queues keep their historical subject contract. Only the
    // internal worker sets this property; HTTP body/query flags never authorize it.
    let messageSubject = isSecureMessage && !rootParentId ? (req.trustedLegacyQueuedSubject === true && req.body?.subject == null ? null : normalizeSecureMessageSubject(req.body?.subject)) : null;
    if (isSecureMessage && rootParentId) {
      const subjectCol = await hasChatMessagesSubjectColumn() ? ', subject' : ', NULL AS subject';
      const encCols = hasEncCols ? ', body_ciphertext, body_iv, body_auth_tag, encryption_key_id' : '';
      // The root was resolved in this thread and authorized above. A reply keeps
      // that subject; a submitted replacement title cannot create a new topic.
      const [[root]] = await pool.execute(`SELECT body${subjectCol}${encCols} FROM chat_messages WHERE id = ? AND thread_id = ? LIMIT 1`, [rootParentId, threadId]);
      if (!root) throw Object.assign(new Error('Original secure message is unavailable'), { status: 404 });
      messageSubject = readChatMessageContent(root).subject;
    }

    let topicId = req.body?.topicId || null;
    if (rootParentId) {
      const [parentTopic] = await pool.execute('SELECT topic_id FROM chat_messages WHERE id = ? AND thread_id = ?', [rootParentId, threadId]);
      if (topicId && parentTopic[0]?.topic_id && topicId !== parentTopic[0].topic_id) return res.status(400).json({ error: { message: 'Reply belongs to a different topic' } });
      topicId = topicId || parentTopic[0]?.topic_id || null;
    }
    if (topicId) {
      const [topics] = await pool.execute('SELECT id FROM chat_topics WHERE id = ? AND thread_id = ?', [topicId, threadId]);
      if (!topics.length) return res.status(404).json({ error: { message: 'Chat topic not found' } });
    }

    let bodyPlain = body;
    let bodyCipher = null;
    let bodyIv = null;
    let bodyTag = null;
    let bodyKeyId = null;
    const senderNeedsEncrypt = roleNorm === 'school_staff' || roleNorm === 'client_guardian';
    let threadNeedsEncrypt = senderNeedsEncrypt;
    if (!threadNeedsEncrypt) {
      try {
        const [ssRows] = await pool.execute(
          `SELECT 1
           FROM chat_thread_participants p
           INNER JOIN users u ON u.id = p.user_id
           WHERE p.thread_id = ?
             AND LOWER(u.role) IN ('school_staff', 'client_guardian')
           LIMIT 1`,
          [threadId]
        );
        threadNeedsEncrypt = (ssRows || []).length > 0;
      } catch {
        threadNeedsEncrypt = senderNeedsEncrypt;
      }
    }
    const requireEncrypt = isSecureMessage || (threadNeedsEncrypt && String(process.env.NODE_ENV || '').toLowerCase() === 'production');

    if (hasEncCols && isChatEncryptionConfigured()) {
      try {
        const enc = isSecureMessage ? encryptChatContent({ body, subject: messageSubject }) : encryptChatText(body);
        bodyCipher = enc.ciphertextB64;
        bodyIv = enc.ivB64;
        bodyTag = enc.authTagB64;
        bodyKeyId = enc.keyId;
        bodyPlain = null;
      } catch (e) {
        if (requireEncrypt) {
          return res.status(503).json({
            error: { message: 'Message encryption required for this conversation is unavailable' }
          });
        }
        console.warn('[chat] Encryption failed, storing plaintext:', e?.message || e);
      }
    } else if (requireEncrypt) {
      return res.status(503).json({
        error: {
          message:
            'Message encryption is required for school staff / guardian conversations. Configure CLIENT_CHAT_ENCRYPTION_KEY_BASE64.'
        }
      });
    }

    const columns = ['thread_id', 'sender_user_id', 'body', 'topic_id'];
    const values = [threadId, req.user.id, bodyCipher ? bodyPlain : body || '', topicId];
    if (hasParentCol) { columns.push('parent_message_id'); values.push(rootParentId); }
    if (hasEncCols && bodyCipher) {
      columns.push('body_ciphertext', 'body_iv', 'body_auth_tag', 'encryption_key_id');
      values.push(bodyCipher, bodyIv, bodyTag, bodyKeyId);
    }
    // V3 bound native sends commit the reservation, message, attachment
    // links and an exact revision receipt in one transaction. No notification
    // or network work is inside that transaction. Queue sends retain V2.
    const bound = req.body?.nativeDraftDispatch != null;
    const draftController = bound ? await import('./conversaNativeDraft.controller.js') : null;
    const atomicNative = bound && draftController.nativeDraftReceiptsEnabled();
    const rootNative = !rootParentId && !topicId && !isSecureMessage;
    if (atomicNative && (!rootNative || (body && !bodyCipher))) {
      return res.status(503).json({error:{code:'DRAFT_UNAVAILABLE',message:'The saved draft cannot be recorded safely. Review before sending.'}});
    }
    const atomicAttachmentTable = atomicNative && incomingAttachments.length ? await hasChatMessageAttachmentsTable() : false;
    if (atomicNative && incomingAttachments.length && !atomicAttachmentTable) {
      return res.status(503).json({error:{code:'DRAFT_UNAVAILABLE',message:'Message attachments cannot be recorded safely.'}});
    }
    async function persistNativeOrSecureMessage(messageDb) {
      const [ins] = await messageDb.execute(`INSERT INTO chat_messages (${columns.join(', ')}) VALUES (${values.map(() => '?').join(', ')})`, values);
      const insertedMessageId = Number(ins.insertId);
      const subjectRaw = isSecureMessage ? '' : String(req.body?.subject || '').trim();
      if (subjectRaw) {
        try {
          await messageDb.execute(`UPDATE chat_messages SET subject = ? WHERE id = ?`, [
            subjectRaw.slice(0, 500),
            insertedMessageId
          ]);
        } catch (e) {
          if (isSecureMessage || atomicNative) throw e;
          /* column may not exist until migration 1391 */
        }
      }

      if (incomingAttachments.length && (atomicNative ? atomicAttachmentTable : await hasChatMessageAttachmentsTable())) {
        const values = incomingAttachments.map(() => '(?, ?, ?, ?, ?, ?, ?, ?)').join(',');
        const params = [];
        for (const a of incomingAttachments) {
          params.push(
            insertedMessageId,
            a.filePath,
            a.mimeType || null,
            a.kind,
            a.width,
            a.height,
            a.byteSize,
            a.originalFilename
          );
        }
        await messageDb.execute(
          `INSERT INTO chat_message_attachments
             (message_id, file_path, mime_type, file_kind, width, height, byte_size, original_filename)
           VALUES ${values}`,
          params
        );
      }
      return insertedMessageId;
    }
    let insertedMessageId;
    if (bound) {
      try {
        const result = await draftController.claimNativeDraftDispatch(req,{threadId,agencyId,body,isRoot:rootNative,
          ...(atomicNative?{persistMessage:persistNativeOrSecureMessage}:{})});
        if (atomicNative) insertedMessageId = result.messageId;
      } catch(error) {
        if(['DRAFT_ACCESS_DENIED','DRAFT_REVISION_CONFLICT','DRAFT_INVALID','DRAFT_NOT_SUPPORTED','DRAFT_UNAVAILABLE'].includes(error?.code))return res.status(error.status).json({error:{code:error.code,message:error.message}});
        throw error;
      }
    }
    if (!atomicNative) {
      const messageDb = isSecureMessage ? await pool.getConnection() : pool;
      try {
        if (isSecureMessage) await messageDb.beginTransaction();
        if(isSecureMessage){
          const {familySharedConversations,assertReviewedFamilyRecipients}=await import('../services/familySharedConversations.service.js');
          const shared=await familySharedConversations.requireAccess(req.user.id,threadId,{forSend:true,db:messageDb});
          const {privateThreadAccess}=await import('../services/dependentPrivateConversation.service.js');
          if(!shared)await privateThreadAccess(req.user.id,threadId,{forSend:true,db:messageDb});
          if(shared){assertReviewedFamilyRecipients({shared,userId:req.user.id,expectedRecipientUserIds:req.body?.expectedRecipientUserIds});const {requireSharedFamilyAck}=await import('../services/sharedFamilyNotice.service.js');await requireSharedFamilyAck({userId:req.user.id,agencyId:shared.agencyId},messageDb);}
        }
        insertedMessageId = await persistNativeOrSecureMessage(messageDb);
        if (isSecureMessage) {
          await recordSecureMessageEvent({ agencyId, threadId, messageId: insertedMessageId, userId: req.user.id, eventType: 'message_sent', req, executor: messageDb });
          await recordSecureMessageInChart({ agencyId, clientId: recordClientId, threadId, messageId: insertedMessageId, senderUserId: req.user.id, executor: messageDb });
          if(req.mobileSecureDelivery?.id)await messageDb.execute("UPDATE mobile_secure_deliveries SET message_id=?,delivery_status='unknown' WHERE id=? AND sender_user_id=? AND message_id IS NULL",[insertedMessageId,req.mobileSecureDelivery.id,req.user.id]);
          await messageDb.commit();
        }
      } catch (e) {
        if (isSecureMessage) await messageDb.rollback();
        throw e;
      } finally {
        if (isSecureMessage) messageDb.release();
      }
    }
    try { const {syncSecureParentContact}=await import('../services/parentContact.service.js'); await syncSecureParentContact(insertedMessageId); }
    catch(e) { console.warn('[parent contact secure]', insertedMessageId, e.code || 'sync_failed'); }
    await pool.execute('UPDATE chat_threads SET updated_at = NOW() WHERE id = ?', [threadId]);

    // Sending acknowledges only the outbound write; it does not read unseen incoming messages.

    // Secure notifications contain only a sign-in link, for every client type.
    try {
      if (isSecureMessage) {
        const { notifySecureThreadParticipants } = await import('../services/secureThreadNotifications.service.js');
        await notifySecureThreadParticipants({ agencyId, threadId, senderUserId: req.user.id,
          clientId: recordClientId, messageId: insertedMessageId });
      }
    } catch (e) {
      console.warn('[chat] client message notify wiring failed:', e?.message || e);
    }

    // Mentions: resolve against thread participants (exclude sender)
    const [partRows] = await pool.execute(
      `SELECT tp.user_id, u.username, u.first_name, u.last_name
         FROM chat_thread_participants tp
         JOIN users u ON u.id = tp.user_id
        WHERE tp.thread_id = ?`,
      [threadId]
    );
    const mentionedIds = resolveMentionedUserIds(body, partRows || [], req.user.id);
    await insertMessageMentions(insertedMessageId, mentionedIds);

    // Notifications: notify other participant if they are away/offline
    const recipients = (partRows || []).map((p) => p.user_id).filter((id) => id !== req.user.id);

    const senderUser = await User.findById(req.user.id);
    const senderName = `${senderUser?.first_name || ''} ${senderUser?.last_name || ''}`.trim() || 'Someone';
    const notificationBody = body || (incomingAttachments.length ? '[attachment]' : '');
    const snippet = notificationBody.length > 120 ? notificationBody.slice(0, 117) + '…' : notificationBody;

    for (const rid of recipients) {
      // Avoid spamming: only notify if this message is newer than last_notified_message_id
      const messageId = insertedMessageId;
      const [[readState]] = await pool.execute(
        'SELECT last_notified_message_id FROM chat_thread_reads WHERE thread_id = ? AND user_id = ?',
        [threadId, rid]
      );
      if (readState?.last_notified_message_id && messageId <= readState.last_notified_message_id) {
        continue;
      }

      await pool.execute(
        `INSERT INTO chat_thread_reads (thread_id, user_id, last_notified_message_id, last_notified_at)
         VALUES (?, ?, ?, NOW())
         ON DUPLICATE KEY UPDATE last_notified_message_id = VALUES(last_notified_message_id), last_notified_at = NOW()`,
        [threadId, rid, messageId]
      );

      await Notification.create({
        type: 'chat_message',
        severity: 'info',
        title: isSecureMessage ? 'New secure message' : 'New chat message',
        message: isSecureMessage ? 'Open Messages by Conversa to read your secure message.' : `${senderName}: ${snippet}`,
        userId: rid,
        agencyId,
        relatedEntityType: 'chat_thread',
        relatedEntityId: threadId,
        audienceJson: { messageId: insertedMessageId },
        actorUserId: req.user.id
      });
    }

    const hasAnnouncementCol = await hasChatMessagesAnnouncementColumn(pool);
    const annCol = hasAnnouncementCol ? ', m.announcement_id' : '';
    const parentCol = hasParentCol ? ', m.parent_message_id' : '';
    const [row] = await pool.execute(
      `SELECT m.id, m.thread_id, m.sender_user_id, m.body${annCol}${parentCol}, m.created_at,
              u.first_name AS sender_first_name, u.last_name AS sender_last_name,
              u.profile_photo_path AS sender_profile_photo_path
       FROM chat_messages m
       JOIN users u ON u.id = m.sender_user_id
       WHERE m.id = ?`,
      [insertedMessageId]
    );
    const out = row[0] || {};
    if (!out.body && body) out.body = body;
    out.message_channel = t.message_channel;
    out.subject = isSecureMessage ? messageSubject : String(req.body?.subject || '').trim().slice(0, 500) || null;
    out.topic_id = topicId;
    out.parent_message_id = out.parent_message_id != null ? Number(out.parent_message_id) : rootParentId;
    out.mentioned_user_ids = mentionedIds;
    out.reply_count = 0;
    out.last_reply_at = null;
    out.attachments = (await loadAttachmentsForMessages([insertedMessageId], hasAnnouncementCol)).get(insertedMessageId) || [];
    out.reactions = (await loadReactionsForMessages([insertedMessageId], req.user.id)).get(insertedMessageId) || [];
    res.status(201).json(out);
  } catch (e) {
    next(e);
  }
};

/**
 * GET /api/chat/inbox/threads
 * Roots where the viewer participates in a reply thread (sent or received a reply).
 */
export const listThreadsInbox = async (req, res, next) => {
  try {
    await pruneUserCompanyEventConversations(req.user.id);
    const { refreshSharedChildMemberships } = await import('../services/guardianSharedMessages.service.js');
    if(!mobileQaAgencyId(req))await refreshSharedChildMemberships(req.user.id);
    if (!(await hasParentMessageColumn())) {
      return res.json({ items: [] });
    }
    const me = req.user.id;
    const agencyId = req.query.agencyId ? parseInt(req.query.agencyId, 10) : null;
    const agencyClause = Number.isFinite(agencyId) && agencyId > 0 ? 'AND t.agency_id = ?' : '';
    // Param order matches `?` placeholders in the SQL below.
    const sqlParams = [me, me, me, me, me];
    if (agencyClause) sqlParams.push(agencyId);

    const mobileCutoff=mobileInboxCutoff(req,sqlParams,'latest.created_at','root.id');
    const previewEncryption=await hasChatMessageEncryptionColumns();
    const rootEncryption=previewEncryption?', root.body_ciphertext AS root_ciphertext,root.body_iv AS root_iv,root.body_auth_tag AS root_tag,root.encryption_key_id AS root_key':'';
    const latestEncryption=previewEncryption?', latest.body_ciphertext AS latest_ciphertext,latest.body_iv AS latest_iv,latest.body_auth_tag AS latest_tag,latest.encryption_key_id AS latest_key':'';
    const currentAccess = await chatCollectionScope(req, { internalOnly: true });
    const [rows] = await pool.execute(
      `SELECT
          root.id AS root_message_id,
          EXISTS(SELECT 1 FROM chat_messages authored WHERE authored.thread_id=root.thread_id AND (authored.id=root.id OR authored.parent_message_id=root.id) AND authored.sender_user_id=${Number(me)} AND NOT EXISTS(SELECT 1 FROM chat_message_deletes hidden WHERE hidden.message_id=authored.id AND hidden.user_id=${Number(me)})) AS has_sent,
          root.thread_id,
          root.body AS root_body${rootEncryption},
          root.created_at AS root_created_at,
          root.sender_user_id AS root_sender_user_id,
          ru.first_name AS root_sender_first_name,
          ru.last_name AS root_sender_last_name,
          t.agency_id,
          a.name AS agency_name,
          t.thread_type,
          t.name AS channel_name,
          t.slug AS channel_slug,
          latest.id AS latest_reply_id,
          latest.body AS latest_reply_body${latestEncryption},
          latest.created_at AS latest_reply_at,
          latest.sender_user_id AS latest_reply_sender_user_id,
          lu.first_name AS latest_reply_first_name,
          lu.last_name AS latest_reply_last_name,
          (
            SELECT COUNT(*)
              FROM chat_messages r2
              LEFT JOIN chat_thread_reads tr
                ON tr.thread_id = r2.thread_id AND tr.user_id = ?
             WHERE r2.parent_message_id = root.id
               AND r2.sender_user_id <> ?
               AND ${chatUnreadPredicate({ messageAlias: 'r2', readAlias: 'tr', userId: me })}
               ${req.quickView?.mobileDeviceSessionId?`AND NOT EXISTS(SELECT 1 FROM chat_message_deletes d WHERE d.message_id=r2.id AND d.user_id=${Number(me)})`:''}
          ) AS unread_reply_count,
          (
            SELECT COUNT(*) FROM chat_messages r3 WHERE r3.parent_message_id = root.id ${req.quickView?.mobileDeviceSessionId?`AND NOT EXISTS(SELECT 1 FROM chat_message_deletes d WHERE d.message_id=r3.id AND d.user_id=${Number(me)})`:''}
          ) AS reply_count
       FROM chat_messages root
       JOIN chat_threads t ON t.id = root.thread_id
       LEFT JOIN agencies a ON a.id = t.agency_id
       JOIN chat_thread_participants tp ON tp.thread_id = t.id AND tp.user_id = ?
       JOIN users ru ON ru.id = root.sender_user_id
       JOIN (
         SELECT parent_message_id, MAX(id) AS max_id
           FROM chat_messages inbox_reply
          WHERE parent_message_id IS NOT NULL
            ${req.quickView?.mobileDeviceSessionId?`AND NOT EXISTS(SELECT 1 FROM chat_message_deletes d WHERE d.message_id=inbox_reply.id AND d.user_id=${Number(me)})`:''}
          GROUP BY parent_message_id
       ) mx ON mx.parent_message_id = root.id
       JOIN chat_messages latest ON latest.id = mx.max_id
       JOIN users lu ON lu.id = latest.sender_user_id
      WHERE t.message_channel = 'internal' AND root.parent_message_id IS NULL AND ${currentAccess}
        AND (
          ${req.quickView?.mobileDeviceSessionId?'TRUE OR ':''}root.sender_user_id = ?
          OR EXISTS (
            SELECT 1 FROM chat_messages r
             WHERE r.parent_message_id = root.id AND r.sender_user_id = ?
          )
        )
        ${agencyClause} ${mobileCutoff}
        ${req.quickView?.mobileDeviceSessionId?`AND NOT EXISTS(SELECT 1 FROM chat_message_deletes d WHERE d.message_id=root.id AND d.user_id=${Number(me)}) AND NOT EXISTS(SELECT 1 FROM chat_message_deletes d WHERE d.message_id=latest.id AND d.user_id=${Number(me)})`:''}
      ${req.quickView?.mobileDeviceSessionId && req.query.filter==='unread'?'HAVING unread_reply_count>0':req.quickView?.mobileDeviceSessionId && req.query.filter==='needs'?`HAVING latest_reply_sender_user_id<>${Number(me)}`:req.quickView?.mobileDeviceSessionId && req.query.filter==='sent'?'HAVING has_sent=1':''}
      ORDER BY latest.created_at DESC,root.id DESC
      LIMIT 80`,
      sqlParams
    );

    const previewText=(row,prefix,fallback)=>{if(fallback)return fallback;if(!row[`${prefix}_ciphertext`])return '';try{return decryptChatText({ciphertextB64:row[`${prefix}_ciphertext`],ivB64:row[`${prefix}_iv`],authTagB64:row[`${prefix}_tag`],keyId:row[`${prefix}_key`] || null});}catch{return 'Message unavailable';}};
    const items = (rows || []).map((r) => ({
      root_message_id: Number(r.root_message_id),
      thread_id: Number(r.thread_id),
      agency_id: Number(r.agency_id),
      agency_name: r.agency_name || null,
      thread_type: r.thread_type || null,
      channel_name: r.channel_name || null,
      channel_slug: r.channel_slug || null,
      has_sent:!!Number(r.has_sent),
      root_body: previewText(r,'root',r.root_body),
      root_created_at: r.root_created_at,
      root_sender: {
        id: Number(r.root_sender_user_id),
        first_name: r.root_sender_first_name || '',
        last_name: r.root_sender_last_name || ''
      },
      latest_reply: {
        id: Number(r.latest_reply_id),
        body: previewText(r,'latest',r.latest_reply_body),
        created_at: r.latest_reply_at,
        sender: {
          id: Number(r.latest_reply_sender_user_id),
          first_name: r.latest_reply_first_name || '',
          last_name: r.latest_reply_last_name || ''
        }
      },
      reply_count: Number(r.reply_count || 0),
      unread_reply_count: Number(r.unread_reply_count || 0)
    }));

    res.json({ items });
  } catch (e) {
    next(e);
  }
};

/**
 * GET /api/chat/inbox/mentions
 * Messages that @mention the viewer.
 */
export const listMentionsInbox = async (req, res, next) => {
  try {
    await pruneUserCompanyEventConversations(req.user.id);
    const { refreshSharedChildMemberships } = await import('../services/guardianSharedMessages.service.js');
    if(!mobileQaAgencyId(req))await refreshSharedChildMemberships(req.user.id);
    if (!(await hasChatMessageMentionsTable())) {
      return res.json({ items: [] });
    }
    const me = req.user.id;
    const agencyId = req.query.agencyId ? parseInt(req.query.agencyId, 10) : null;
    const agencyClause = Number.isFinite(agencyId) && agencyId > 0 ? 'AND t.agency_id = ?' : '';
    const hasParentCol = await hasParentMessageColumn();
    const parentCol = hasParentCol ? 'm.parent_message_id,' : '';
    const sqlParams = [me, me];
    if (agencyClause) sqlParams.push(agencyId);

    const mobileCutoff=mobileInboxCutoff(req,sqlParams,'mn.created_at','m.id');
    const currentAccess = await chatCollectionScope(req, { internalOnly: true });
    const [rows] = await pool.execute(
      `SELECT
          m.id AS message_id,
          m.thread_id,
          m.body,
          m.created_at,
          ${parentCol}
          m.sender_user_id,
          u.first_name AS sender_first_name,
          u.last_name AS sender_last_name,
          t.agency_id,
          t.thread_type,
          t.name AS channel_name,
          t.slug AS channel_slug,
          mn.created_at AS mentioned_at,
          (CASE WHEN ${chatUnreadPredicate({ userId: me })} THEN 0 ELSE 1 END) AS is_read
       FROM chat_message_mentions mn
       JOIN chat_messages m ON m.id = mn.message_id
       JOIN chat_threads t ON t.id = m.thread_id
       JOIN chat_thread_participants tp ON tp.thread_id = t.id AND tp.user_id = ?
       JOIN users u ON u.id = m.sender_user_id
      WHERE t.message_channel = 'internal' AND mn.mentioned_user_id = ? AND ${currentAccess}
        ${agencyClause} ${mobileCutoff}
        ${req.quickView?.mobileDeviceSessionId?`AND NOT EXISTS(SELECT 1 FROM chat_message_deletes d WHERE d.message_id=m.id AND d.user_id=${Number(me)})`:''}
        ${req.quickView?.mobileDeviceSessionId && ['unread','needs'].includes(req.query.filter)?`AND ${mobileUnreadMessage(req)}`:''}
      ORDER BY mn.created_at DESC,m.id DESC
      LIMIT 80`,
      sqlParams
    );

    const items = (rows || []).map((r) => ({
      message_id: Number(r.message_id),
      thread_id: Number(r.thread_id),
      agency_id: Number(r.agency_id),
      thread_type: r.thread_type || null,
      channel_name: r.channel_name || null,
      channel_slug: r.channel_slug || null,
      body: r.body || '',
      created_at: r.created_at,
      mentioned_at: r.mentioned_at,
      parent_message_id: r.parent_message_id != null ? Number(r.parent_message_id) : null,
      is_read: Boolean(r.is_read),
      sender: {
        id: Number(r.sender_user_id),
        first_name: r.sender_first_name || '',
        last_name: r.sender_last_name || ''
      }
    }));

    res.json({ items });
  } catch (e) {
    next(e);
  }
};

export const unsendMessage = async (req, res, next) => {
  try {
    const threadId = parseInt(req.params.threadId, 10);
    const messageId = parseInt(req.params.messageId, 10);
    if (!threadId || !messageId) {
      return res.status(400).json({ error: { message: 'threadId and messageId are required' } });
    }
    await assertThreadAccess(req.user.id, threadId,{requireActiveAgency:!!req.quickView?.mobileDeviceSessionId});
    const [secureThread] = await pool.execute('SELECT message_channel FROM chat_threads WHERE id = ?', [threadId]);
    if (secureThread[0]?.message_channel === 'secure') return res.status(409).json({ error: { message: 'Sent secure messages are retained in the record. Send a correction or hide the message from your inbox.' } });

    await assertCanReadFamilySecureMessage({userId:req.user.id,messageId,threadId});
    const hasEncCols = await hasChatMessageEncryptionColumns();
    const encCols = hasEncCols ? ', body_ciphertext, body_iv, body_auth_tag, encryption_key_id' : '';
    const [[msg]] = await pool.execute(
      `SELECT id, thread_id, sender_user_id, body${encCols}, created_at FROM chat_messages WHERE id = ? AND thread_id = ? LIMIT 1`,
      [messageId, threadId]
    );
    if (!msg) return res.status(404).json({ error: { message: 'Message not found' } });
    let msgBody = msg.body;
    if (!msgBody && msg.body_ciphertext && msg.body_iv && msg.body_auth_tag) {
      try {
        msgBody = decryptChatText({
          ciphertextB64: msg.body_ciphertext,
          ivB64: msg.body_iv,
          authTagB64: msg.body_auth_tag,
          keyId: msg.encryption_key_id || null
        });
      } catch {
        msgBody = '';
      }
    }
    if (Number(msg.sender_user_id) !== Number(req.user.id)) {
      return res.status(403).json({ error: { message: 'Access denied' } });
    }

    // Only allow unsend if the recipient has not read this message.
    let otherLastReadMessageId = null;
    const [parts] = await pool.execute(
      'SELECT user_id FROM chat_thread_participants WHERE thread_id = ? AND user_id <> ?',
      [threadId, req.user.id]
    );
    const recipientIds = (parts || []).map((p) => Number(p.user_id)).filter(Boolean);
    if (recipientIds.length) {
      const placeholders = recipientIds.map(() => '?').join(',');
      const [reads] = await pool.execute(
        `SELECT last_read_message_id
         FROM chat_thread_reads
         WHERE thread_id = ? AND user_id IN (${placeholders})`,
        [threadId, ...recipientIds]
      );
      for (const r of reads || []) {
        const v = r?.last_read_message_id ? Number(r.last_read_message_id) : null;
        if (!v) continue;
        if (!otherLastReadMessageId || v > otherLastReadMessageId) otherLastReadMessageId = v;
      }
    }
    if (otherLastReadMessageId && Number(messageId) <= Number(otherLastReadMessageId)) {
      return res.status(409).json({ error: { message: 'Cannot unsend: message was already read' } });
    }

    // A visible message may have arrived through polling without advancing the
    // unread cursor. Its recorded view still prevents unsending it.
    if ((await loadViewedMessageIds([messageId], req.user.id)).has(messageId)) {
      return res.status(409).json({ error: { message: 'Cannot unsend: message was already seen' } });
    }

    await pool.execute('DELETE FROM chat_messages WHERE id = ? AND thread_id = ?', [messageId, threadId]);
    await pool.execute('UPDATE chat_threads SET updated_at = NOW() WHERE id = ?', [threadId]);

    // Best-effort: delete the notification that contains this message snippet (if it was created).
    try {
      const senderUser = await User.findById(req.user.id);
      const senderName = `${senderUser?.first_name || ''} ${senderUser?.last_name || ''}`.trim() || 'Someone';
      const b = String(msgBody || '');
      const snippet = b.length > 120 ? b.slice(0, 117) + '…' : b;
      const notificationMessage = `${senderName}: ${snippet}`;
      for (const rid of recipientIds) {
        // Delete the most specific match (thread + recipient + exact message text).
        await pool.execute(
          `DELETE FROM notifications
           WHERE user_id = ?
             AND type = 'chat_message'
             AND related_entity_type = 'chat_thread'
             AND related_entity_id = ?
             AND message = ?`,
          [rid, threadId, notificationMessage]
        );
      }
    } catch {
      // ignore
    }

    res.json({ ok: true });
  } catch (e) {
    next(e);
  }
};

export const deleteForMe = async (req, res, next) => {
  try {
    const threadId = parseInt(req.params.threadId, 10);
    const messageId = parseInt(req.params.messageId, 10);
    if (!threadId || !messageId) {
      return res.status(400).json({ error: { message: 'threadId and messageId are required' } });
    }
    await assertThreadAccess(req.user.id, threadId,{requireActiveAgency:!!req.quickView?.mobileDeviceSessionId});

    await assertCanReadFamilySecureMessage({userId:req.user.id,messageId,threadId});
    const hasEncCols = await hasChatMessageEncryptionColumns();
    const encCols = hasEncCols ? ', body_ciphertext, body_iv, body_auth_tag, encryption_key_id' : '';
    const [[msg]] = await pool.execute(
      `SELECT id, thread_id, sender_user_id, body${encCols} FROM chat_messages WHERE id = ? AND thread_id = ? LIMIT 1`,
      [messageId, threadId]
    );
    if (!msg) return res.status(404).json({ error: { message: 'Message not found' } });
    let msgBody = msg.body;
    if (!msgBody && msg.body_ciphertext && msg.body_iv && msg.body_auth_tag) {
      try {
        msgBody = decryptChatText({
          ciphertextB64: msg.body_ciphertext,
          ivB64: msg.body_iv,
          authTagB64: msg.body_auth_tag,
          keyId: msg.encryption_key_id || null
        });
      } catch {
        msgBody = '';
      }
    }

    await pool.execute(
      `INSERT INTO chat_message_deletes (message_id, user_id)
       VALUES (?, ?)
       ON DUPLICATE KEY UPDATE deleted_at = CURRENT_TIMESTAMP`,
      [messageId, req.user.id]
    );

    // Personal deletion is excluded by unread queries; it never reads other messages.

    // Best-effort: remove the associated notification for THIS user (if present).
    try {
      const senderUser = await User.findById(msg.sender_user_id);
      const senderName = `${senderUser?.first_name || ''} ${senderUser?.last_name || ''}`.trim() || 'Someone';
      const b = String(msgBody || '');
      const snippet = b.length > 120 ? b.slice(0, 117) + '…' : b;
      const notificationMessage = `${senderName}: ${snippet}`;
      await pool.execute(
        `DELETE FROM notifications
         WHERE user_id = ?
           AND type = 'chat_message'
           AND related_entity_type = 'chat_thread'
           AND related_entity_id = ?
           AND message = ?`,
        [req.user.id, threadId, notificationMessage]
      );
    } catch {
      // ignore
    }

    res.json({ ok: true });
  } catch (e) {
    next(e);
  }
};

export const bulkDeleteForMe = async (req, res, next) => {
  try {
    const threadId = parseInt(req.params.threadId, 10);
    if (!threadId) return res.status(400).json({ error: { message: 'threadId is required' } });
    await assertThreadAccess(req.user.id, threadId,{requireActiveAgency:!!req.quickView?.mobileDeviceSessionId});

    const idsRaw = req.body?.messageIds;
    if (!Array.isArray(idsRaw) || idsRaw.length === 0) {
      return res.status(400).json({ error: { message: 'messageIds must be a non-empty array' } });
    }
    const messageIds = [...new Set(idsRaw.map((x) => parseInt(x, 10)).filter((n) => Number.isFinite(n) && n > 0))].slice(0, 500);
    if (messageIds.length === 0) {
      return res.status(400).json({ error: { message: 'No valid messageIds provided' } });
    }

    // Only delete messages that belong to this thread.
    const placeholders = messageIds.map(() => '?').join(',');
    const [rows] = await pool.execute(
      `SELECT id
       FROM chat_messages m
       WHERE thread_id = ? AND ${familyMessageVisibilitySql(req.user.id)} AND id IN (${placeholders})`,
      [threadId, ...messageIds]
    );
    const validIds = (rows || []).map((r) => Number(r.id)).filter(Boolean);
    if (validIds.length === 0) return res.json({ ok: true, deletedCount: 0 });

    const placeholders2 = validIds.map(() => '?').join(',');
    // Insert per-user deletes.
    await pool.execute(
      `INSERT INTO chat_message_deletes (message_id, user_id)
       SELECT id, ?
       FROM chat_messages
       WHERE thread_id = ? AND id IN (${placeholders2})
       ON DUPLICATE KEY UPDATE deleted_at = CURRENT_TIMESTAMP`,
      [req.user.id, threadId, ...validIds]
    );

    // Personal deletion is excluded by unread queries; it never reads other messages.

    res.json({ ok: true, deletedCount: validIds.length });
  } catch (e) {
    next(e);
  }
};

export const markRead = async (req, res, next) => {
  try {
    requireBodyReceiptEpoch(req.body);
    const threadId = Number(req.params.threadId);
    const supplied = req.body?.lastReadMessageId;
    let lastReadMessageId = supplied == null ? null : Number(supplied);
    if (!Number.isSafeInteger(threadId) || threadId <= 0 || (supplied != null && (!Number.isSafeInteger(lastReadMessageId) || lastReadMessageId < 0))) {
      return res.status(400).json({ error: { message: 'A valid conversation and read position are required.' } });
    }
    await assertThreadAccess(req.user.id, threadId,{requireActiveAgency:!!req.quickView?.mobileDeviceSessionId});
    const receipt = await withReadEpoch(req.user.id, req.body?.observedReadEpoch, async db => {
      if (lastReadMessageId == null) {
        const [[last]] = await db.execute(`SELECT MAX(m.id) AS max_id FROM chat_messages m WHERE thread_id=?
          AND ${familyMessageVisibilitySql(req.user.id)} AND NOT EXISTS(SELECT 1 FROM chat_message_deletes d WHERE d.message_id=m.id AND d.user_id=?)`, [threadId,req.user.id]);
        lastReadMessageId = Number(last?.max_id || 0);
      }
      if (!lastReadMessageId) return { readThroughMessageId: 0 };
      const [[message]] = await db.execute(`SELECT m.id FROM chat_messages m WHERE m.id=? AND m.thread_id=?
        AND ${familyMessageVisibilitySql(req.user.id)} AND NOT EXISTS(SELECT 1 FROM chat_message_deletes d WHERE d.message_id=m.id AND d.user_id=?)`, [lastReadMessageId,threadId,req.user.id]);
      if (!message) throw Object.assign(new Error('Refresh this conversation before marking it read.'), {status:409});
      await assertCanReadFamilySecureMessage({userId:req.user.id,messageId:lastReadMessageId,threadId,checkCurrent:false},db);
      await db.execute(`INSERT INTO chat_thread_reads (thread_id,user_id,last_read_message_id,last_read_at,forced_unread)
        VALUES (?,?,?,NOW(),0) ON DUPLICATE KEY UPDATE
          last_read_message_id=GREATEST(COALESCE(last_read_message_id,0),VALUES(last_read_message_id)),last_read_at=NOW(),forced_unread=0`, [threadId,req.user.id,lastReadMessageId]);
      return {readThroughMessageId:lastReadMessageId};
    });
    res.json({ok:true,readAcknowledged:receipt.applied,readEpoch:receipt.readEpoch,...receipt.value});
  } catch (e) { next(e); }
};

export const markUnread = async (req, res, next) => {
  try {
    const threadId = Number(req.params.threadId);
    if (!Number.isSafeInteger(threadId) || threadId <= 0) return res.status(400).json({error:{message:'A valid conversation is required.'}});
    await assertThreadAccess(req.user.id,threadId,{requireActiveAgency:!!req.quickView?.mobileDeviceSessionId});
    const receipt = await markUnreadEpoch(req.user.id, async db => {
      const [[last]] = await db.execute(`SELECT MAX(m.id) AS last_inbound FROM chat_messages m WHERE thread_id=?
        AND ${familyMessageVisibilitySql(req.user.id)} AND sender_user_id<>?
        AND NOT EXISTS(SELECT 1 FROM chat_message_deletes d WHERE d.message_id=m.id AND d.user_id=?)`,[threadId,req.user.id,req.user.id]);
      const lastInbound=Number(last?.last_inbound||0);
      if (!lastInbound) return {unread:false};
      await db.execute(`INSERT INTO chat_thread_reads (thread_id,user_id,last_read_message_id,last_read_at,forced_unread)
        VALUES (?,?,?,NOW(),1) ON DUPLICATE KEY UPDATE last_read_message_id=VALUES(last_read_message_id),last_read_at=NOW(),forced_unread=1`,[threadId,req.user.id,Math.max(0,lastInbound-1)]);
      await db.execute('DELETE FROM chat_message_views WHERE user_id=? AND message_id=?',[req.user.id,lastInbound]);
      return {unread:true};
    });
    res.json({ok:true,readEpoch:receipt.readEpoch,...receipt.value});
  } catch (e) { next(e); }
};

export const getThreadMeta = async (req, res, next) => {
  try {
    const threadId = parseInt(req.params.threadId, 10);
    if (!threadId) return res.status(400).json({ error: { message: 'threadId is required' } });
    await assertThreadAccess(req.user.id, threadId,{requireActiveAgency:!!req.quickView?.mobileDeviceSessionId});

    const [[t]] = await pool.execute(
      `SELECT t.id AS thread_id,
              t.agency_id,
              t.organization_id,
              t.company_event_id,
              t.thread_type,
              t.name AS thread_name,
              t.message_channel, t.client_id,
              org.slug AS organization_slug,
              org.name AS organization_name
       FROM chat_threads t
       LEFT JOIN agencies org ON org.id = t.organization_id
       WHERE t.id = ?
       LIMIT 1`,
      [threadId]
    );
    if (!t) return res.status(404).json({ error: { message: 'Thread not found' } });
    const roleNorm2 = String(req.user?.role || '').toLowerCase();
    const evMeta = t.company_event_id ? Number(t.company_event_id) : null;
    const sbThread =
      String(t.thread_type || '').toLowerCase() === 'skill_builders_event' &&
      evMeta &&
      Number.isFinite(evMeta) &&
      evMeta > 0;
    if (roleNorm2 === 'client_guardian' && sbThread) {
      const okG = await guardianCanPostSkillBuilderEventChat(req.user.id, evMeta);
      if (!okG) return res.status(403).json({ error: { message: 'Access denied' } });
    } else if (t.thread_type !== 'client_secure' && !await assertCompanyEventConversationMember({ threadId, userId: req.user.id })) {
      await assertAgencyOrOrgAccess(req.user, t.agency_id, t.organization_id || null);
    }

    let eventTitle = null;
    if (sbThread) {
      try {
        const [[ev]] = await pool.execute('SELECT title FROM company_events WHERE id = ? LIMIT 1', [evMeta]);
        eventTitle = String(ev?.title || '').trim() || null;
      } catch {
        eventTitle = null;
      }
    }

    res.json({
      thread_id: t.thread_id,
      agency_id: t.agency_id,
      organization_id: t.organization_id || null,
      organization_slug: t.organization_slug || null,
      organization_name: t.organization_name || null,
      thread_type: t.thread_type || 'direct',
      message_channel: t.message_channel, client_id: t.client_id || null,
      thread_name: t.thread_name || null,
      company_event_id: t.company_event_id || null,
      event_title: eventTitle,
      ...await describeFamilySecureThread(req.user.id,threadId)
    });
  } catch (e) {
    next(e);
  }
};

async function tableExists(name) {
  try {
    const [rows] = await pool.execute(
      `SELECT 1 FROM information_schema.tables
       WHERE table_schema = DATABASE() AND table_name = ?
       LIMIT 1`,
      [name]
    );
    return (rows || []).length > 0;
  } catch {
    return false;
  }
}

/** GET /api/chat/inbox/files */
export const listFilesInbox = async (req, res, next) => {
  try {
    await pruneUserCompanyEventConversations(req.user.id);
    const { refreshSharedChildMemberships } = await import('../services/guardianSharedMessages.service.js');
    if(!mobileQaAgencyId(req))await refreshSharedChildMemberships(req.user.id);
    if (!(await tableExists('chat_message_attachments'))) {
      return res.json({ files: [] });
    }
    const limitRaw = parseInt(req.query?.limit, 10);
    const limit = Number.isFinite(limitRaw) ? Math.max(1, Math.min(limitRaw, 100)) : 50;
    const sqlParams=[req.user.id,req.user.id];const mobileCutoff=mobileInboxCutoff(req,sqlParams,'a.created_at','a.id');
    const qaAgencyId=mobileQaAgencyId(req);if(qaAgencyId)sqlParams.push(qaAgencyId);
    const currentAccess = await chatCollectionScope(req, { internalOnly: true });
    const [rows] = await pool.execute(
      `SELECT a.id, a.message_id, a.file_path, a.mime_type, a.file_kind, a.original_filename,
              a.byte_size, a.created_at,
              m.thread_id, m.parent_message_id, m.body, m.sender_user_id, m.created_at AS message_created_at,
              t.thread_type, t.name AS channel_name,
              u.first_name AS sender_first_name, u.last_name AS sender_last_name
       FROM chat_message_attachments a
       INNER JOIN chat_messages m ON m.id = a.message_id
       INNER JOIN chat_threads t ON t.id = m.thread_id
       INNER JOIN chat_thread_participants p ON p.thread_id = t.id AND p.user_id = ?
       LEFT JOIN users u ON u.id = m.sender_user_id
       LEFT JOIN chat_message_deletes d ON d.message_id = m.id AND d.user_id = ?
       WHERE t.message_channel = 'internal' AND d.message_id IS NULL AND ${currentAccess} ${mobileCutoff} ${qaAgencyId?'AND t.agency_id=?':''}
         ${req.quickView?.mobileDeviceSessionId && req.query.filter==='unread'?`AND ${mobileUnreadMessage(req)}`:req.quickView?.mobileDeviceSessionId && req.query.filter==='needs'?'AND 1=0':''}
       ORDER BY a.created_at DESC,a.id DESC
       LIMIT ${limit}`,
      sqlParams
    );
    const files = (rows || []).map((r) => {
      let body = r.body;
      // best-effort: leave encrypted body blank in list preview
      if (!body) body = '';
      return {
        id: r.id,
        message_id: r.message_id,
        thread_id: r.thread_id,
        root_message_id: r.parent_message_id || null,
        file_path: r.file_path,
        mime_type: r.mime_type,
        file_kind: r.file_kind,
        original_filename: r.original_filename,
        byte_size: r.byte_size,
        created_at: r.created_at,
        thread_type: r.thread_type,
        channel_name: r.channel_name,
        sender: {
          id: r.sender_user_id,
          first_name: r.sender_first_name,
          last_name: r.sender_last_name
        },
        body_preview: String(body || '').slice(0, 80)
      };
    });
    res.json({ files });
  } catch (e) {
    next(e);
  }
};

/** GET /api/chat/inbox/bookmarks */
export const listBookmarksInbox = async (req, res, next) => {
  try {
    await pruneUserCompanyEventConversations(req.user.id);
    const { refreshSharedChildMemberships } = await import('../services/guardianSharedMessages.service.js');
    if(!mobileQaAgencyId(req))await refreshSharedChildMemberships(req.user.id);
    if (!(await tableExists('chat_message_bookmarks'))) {
      return res.json({ bookmarks: [] });
    }
    const currentAccess = await chatCollectionScope(req, { internalOnly: true });
    const [rows] = await pool.execute(
      `SELECT b.message_id, b.created_at AS bookmarked_at,
              m.thread_id, m.body, m.sender_user_id, m.created_at,
              t.thread_type, t.name AS channel_name,
              u.first_name AS sender_first_name, u.last_name AS sender_last_name
       FROM chat_message_bookmarks b
       INNER JOIN chat_messages m ON m.id = b.message_id
       INNER JOIN chat_threads t ON t.id = m.thread_id
       INNER JOIN chat_thread_participants p ON p.thread_id = t.id AND p.user_id = ?
       LEFT JOIN users u ON u.id = m.sender_user_id
       WHERE t.message_channel = 'internal' AND b.user_id = ? AND ${currentAccess}
       ORDER BY b.created_at DESC
       LIMIT 100`,
      [req.user.id, req.user.id]
    );
    res.json({
      bookmarks: (rows || []).map((r) => ({
        message_id: r.message_id,
        thread_id: r.thread_id,
        bookmarked_at: r.bookmarked_at,
        body: r.body || '',
        created_at: r.created_at,
        thread_type: r.thread_type,
        channel_name: r.channel_name,
        sender: {
          id: r.sender_user_id,
          first_name: r.sender_first_name,
          last_name: r.sender_last_name
        }
      }))
    });
  } catch (e) {
    next(e);
  }
};

/** POST /api/chat/messages/:messageId/bookmark */
export const bookmarkMessage = async (req, res, next) => {
  try {
    if (!(await tableExists('chat_message_bookmarks'))) {
      return res.status(409).json({ error: { message: 'Bookmarks not enabled (run migration 1003)' } });
    }
    const messageId = parseInt(req.params.messageId, 10);
    if (!messageId) return res.status(400).json({ error: { message: 'Invalid message id' } });
    const [[msg]] = await pool.execute(
      `SELECT m.id, m.thread_id FROM chat_messages m WHERE m.id = ? LIMIT 1`,
      [messageId]
    );
    if (!msg) return res.status(404).json({ error: { message: 'Message not found' } });
    await assertThreadAccess(req.user.id, msg.thread_id);
    await assertCanReadFamilySecureMessage({userId:req.user.id,messageId,threadId:msg.thread_id});
    await pool.execute(
      `INSERT INTO chat_message_bookmarks (user_id, message_id)
       VALUES (?, ?)
       ON DUPLICATE KEY UPDATE created_at = created_at`,
      [req.user.id, messageId]
    );
    res.json({ ok: true, message_id: messageId });
  } catch (e) {
    next(e);
  }
};

/** DELETE /api/chat/messages/:messageId/bookmark */
export const unbookmarkMessage = async (req, res, next) => {
  try {
    if (!(await tableExists('chat_message_bookmarks'))) {
      return res.status(409).json({ error: { message: 'Bookmarks not enabled' } });
    }
    const messageId = parseInt(req.params.messageId, 10);
    if (!messageId) return res.status(400).json({ error: { message: 'Invalid message id' } });
    await pool.execute(
      `DELETE FROM chat_message_bookmarks WHERE user_id = ? AND message_id = ?`,
      [req.user.id, messageId]
    );
    res.json({ ok: true });
  } catch (e) {
    next(e);
  }
};

/** GET /api/chat/inbox/pins — pins across threads the user can access */
export const listPinsInbox = async (req, res, next) => {
  try {
    await pruneUserCompanyEventConversations(req.user.id);
    if (!(await tableExists('chat_thread_pins'))) {
      return res.json({ pins: [] });
    }
    const currentAccess = await chatCollectionScope(req, { internalOnly: true });
    const [rows] = await pool.execute(
      `SELECT pin.thread_id, pin.message_id, pin.pinned_by_user_id, pin.created_at AS pinned_at,
              m.body, m.sender_user_id, m.created_at,
              t.thread_type, t.name AS channel_name,
              u.first_name AS sender_first_name, u.last_name AS sender_last_name
       FROM chat_thread_pins pin
       INNER JOIN chat_messages m ON m.id = pin.message_id
       INNER JOIN chat_threads t ON t.id = pin.thread_id AND m.thread_id=t.id
       INNER JOIN chat_thread_participants p ON p.thread_id = t.id AND p.user_id = ?
       LEFT JOIN users u ON u.id = m.sender_user_id
       WHERE t.message_channel = 'internal' AND ${currentAccess}
       ORDER BY pin.created_at DESC
       LIMIT 100`,
      [req.user.id]
    );
    res.json({
      pins: (rows || []).map((r) => ({
        thread_id: r.thread_id,
        message_id: r.message_id,
        pinned_at: r.pinned_at,
        pinned_by_user_id: r.pinned_by_user_id,
        body: r.body || '',
        created_at: r.created_at,
        thread_type: r.thread_type,
        channel_name: r.channel_name,
        sender: {
          id: r.sender_user_id,
          first_name: r.sender_first_name,
          last_name: r.sender_last_name
        }
      }))
    });
  } catch (e) {
    next(e);
  }
};

/** POST /api/chat/messages/:messageId/pin */
export const pinMessage = async (req, res, next) => {
  try {
    if (!(await tableExists('chat_thread_pins'))) {
      return res.status(409).json({ error: { message: 'Pins not enabled (run migration 1003)' } });
    }
    const messageId = parseInt(req.params.messageId, 10);
    if (!messageId) return res.status(400).json({ error: { message: 'Invalid message id' } });
    const [[msg]] = await pool.execute(
      `SELECT m.id, m.thread_id FROM chat_messages m WHERE m.id = ? LIMIT 1`,
      [messageId]
    );
    if (!msg) return res.status(404).json({ error: { message: 'Message not found' } });
    await assertThreadAccess(req.user.id, msg.thread_id);
    await assertCanReadFamilySecureMessage({userId:req.user.id,messageId,threadId:msg.thread_id});
    await pool.execute(
      `INSERT INTO chat_thread_pins (thread_id, message_id, pinned_by_user_id)
       VALUES (?, ?, ?)
       ON DUPLICATE KEY UPDATE pinned_by_user_id = VALUES(pinned_by_user_id)`,
      [msg.thread_id, messageId, req.user.id]
    );
    res.json({ ok: true, message_id: messageId, thread_id: msg.thread_id });
  } catch (e) {
    next(e);
  }
};

/** DELETE /api/chat/messages/:messageId/pin */
export const unpinMessage = async (req, res, next) => {
  try {
    if (!(await tableExists('chat_thread_pins'))) {
      return res.status(409).json({ error: { message: 'Pins not enabled' } });
    }
    const messageId = parseInt(req.params.messageId, 10);
    if (!messageId) return res.status(400).json({ error: { message: 'Invalid message id' } });
    const [[msg]] = await pool.execute(
      `SELECT m.id, m.thread_id FROM chat_messages m WHERE m.id = ? LIMIT 1`,
      [messageId]
    );
    if (!msg) return res.status(404).json({ error: { message: 'Message not found' } });
    await assertThreadAccess(req.user.id, msg.thread_id);
    await assertCanReadFamilySecureMessage({userId:req.user.id,messageId,threadId:msg.thread_id});
    await pool.execute(
      `DELETE FROM chat_thread_pins WHERE thread_id = ? AND message_id = ?`,
      [msg.thread_id, messageId]
    );
    res.json({ ok: true });
  } catch (e) {
    next(e);
  }
};

/**
 * POST /api/chat/threads/:threadId/start-meeting
 * body: { kind?: 'TEAM_MEETING' | 'HUDDLE', title?, durationMinutes? }
 */
export const startMeetingFromThread = async (req, res, next) => {
  try {
    const threadId = parseInt(req.params.threadId, 10);
    if (!threadId) return res.status(400).json({ error: { message: 'threadId is required' } });
    await assertThreadAccess(req.user.id, threadId,{requireActiveAgency:!!req.quickView?.mobileDeviceSessionId});

    const [[t]] = await pool.execute(
      `SELECT id, agency_id, organization_id, thread_type FROM chat_threads WHERE id = ? LIMIT 1`,
      [threadId]
    );
    if (!t) return res.status(404).json({ error: { message: 'Thread not found' } });
    if (String(t.thread_type || '').toLowerCase() !== 'direct') {
      return res.status(400).json({ error: { message: 'Meetings can only be started from direct messages' } });
    }

    const [parts] = await pool.execute(
      `SELECT user_id FROM chat_thread_participants WHERE thread_id = ?`,
      [threadId]
    );
    const other = (parts || []).map((p) => Number(p.user_id)).find((id) => id && id !== Number(req.user.id));
    if (!other) {
      return res.status(400).json({ error: { message: 'Could not find the other participant' } });
    }

    const meeting = await startAdhocTeamMeeting({
      actorUserId: req.user.id,
      actorRole: req.user.role,
      agencyId: t.agency_id,
      withUserId: other,
      kind: req.body?.kind || 'TEAM_MEETING',
      title: req.body?.title || null,
      durationMinutes: req.body?.durationMinutes,
      description: `Started from Messages thread #${threadId}`
    });

    // Post join link into the thread (best-effort)
    try {
      const linkBody = `${meeting.kind === 'HUDDLE' ? 'Huddle' : 'Video meeting'} started: ${meeting.joinUrl}`;
      let bodyPlain = linkBody;
      let bodyCipher = null;
      let bodyIv = null;
      let bodyTag = null;
      let bodyKeyId = null;
      const hasEncCols = await hasChatMessageEncryptionColumns();
      if (hasEncCols && isChatEncryptionConfigured()) {
        try {
          const enc = encryptChatText(linkBody);
          bodyCipher = enc.ciphertextB64;
          bodyIv = enc.ivB64;
          bodyTag = enc.authTagB64;
          bodyKeyId = enc.keyId;
          bodyPlain = null;
        } catch {
          bodyPlain = linkBody;
        }
      }
      if (hasEncCols && bodyCipher) {
        await pool.execute(
          `INSERT INTO chat_messages (thread_id, sender_user_id, body, body_ciphertext, body_iv, body_auth_tag, encryption_key_id)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
          [threadId, req.user.id, bodyPlain, bodyCipher, bodyIv, bodyTag, bodyKeyId]
        );
      } else {
        await pool.execute(
          'INSERT INTO chat_messages (thread_id, sender_user_id, body) VALUES (?, ?, ?)',
          [threadId, req.user.id, linkBody]
        );
      }
    } catch {
      // ignore link post failure
    }

    res.status(201).json(meeting);
  } catch (e) {
    if (e?.status) return res.status(e.status).json({ error: { message: e.message } });
    next(e);
  }
};
