import { withReadEpoch, markUnreadEpoch } from '../services/conversaReadEpoch.service.js';
import { markCommunicationReadThrough } from '../services/conversaReadState.service.js';
import { markSmsReadPosition } from '../services/conversaSmsReadState.service.js';
import { communicationReadQuery } from '../services/communicationReadQuery.js';
import { messageFeedBoundary } from '../utils/messageFeedCursor.js';
import { assignedSmsConversationSql, sentSmsConversationSql, supportReminderSmsConversationSql, latestInboundSmsAtSql } from '../utils/assignedSmsAccessSql.js';
import pool from '../config/database.js';
import { decryptTicketMessageRow } from '../utils/supportTicketCrypto.js';
import { groupEmailConversationSql, schoolGroupConversationSql, personalConversationUnreadSql } from '../services/groupEmailConversationPolicy.js';
import { messageInboxPolicySql, messageInboxPolicyCteSql, INBOX_REVIEW_CATEGORIES, CLAIMED_TICKET_NOTICE_CATEGORY, claimedTicketEmailSql } from '../services/messageInboxPolicy.js';
import { mailboxAccessCteSql, resolvedMailboxVisibilitySql } from '../services/privateMailboxPolicy.js';
import { authoritativeConversationTicketSql, conversationTicketRelationshipSql, legacyEmailAppTicketSql } from '../services/conversationTicketPolicy.js';

const canonicalEmailStatusSql = `(CASE WHEN t.id IS NULL THEN c.status WHEN t.status IN ('closed','resolved','done') THEN 'resolved'
                WHEN t.status IN ('answered','waiting','pending_external') THEN 'waiting_on_them'
                WHEN t.status='follow_up' THEN 'follow_up' ELSE 'needs_reply' END)`;

async function hydrateTicketMessageBodies(messages) {
  const ids = [...new Set(messages.map((m) => Number(m?.support_ticket_message_id)).filter(Boolean))];
  if (!ids.length) return messages;
  const [rows] = await pool.execute(`SELECT * FROM support_ticket_messages WHERE id IN (${ids.map(() => '?').join(',')})`, ids);
  const byId = new Map(rows.map((row) => [Number(row.id), decryptTicketMessageRow(row)]));
  return messages.map((m) => {
    if (!m.support_ticket_message_id) return m;
    const canonical = byId.get(Number(m.support_ticket_message_id));
    if (!canonical || Number(canonical.is_deleted)) return { ...m, body_text: '', body_html: null, send_status: 'cancelled' };
    return { ...m, body_text: canonical.body, body_html: null,
      is_internal_note: m.auto_reply_kind==='support_ticket_forward' ? false : !!canonical.is_internal || m.is_internal_note };
  });
}

function parseJson(v, fallback = null) {
  if (v == null) return fallback;
  if (typeof v === 'object') return v;
  try {
    return JSON.parse(v);
  } catch {
    return fallback;
  }
}

function mapMessage(row) {
  if (!row) return null;
  return {
    ...row,
    from: parseJson(row.from_json, null),
    to: parseJson(row.to_json, []),
    cc: parseJson(row.cc_json, []),
    bcc: parseJson(row.bcc_json, []),
    is_internal_note: !!row.is_internal_note,
    is_auto_reply: !!row.is_auto_reply,
    auto_reply_kind: row.auto_reply_kind || null,
    send_status: row.send_status || 'sent',
    scheduled_send_at: row.scheduled_send_at || null,
    undo_expires_at: row.undo_expires_at || null
  };
}

class CommunicationConversation {
  static async findById(id, executor = pool) {
    const [rows] = await executor.execute(
      `SELECT c.*,
              ${conversationTicketRelationshipSql()} AS ticket_relationship,
              (CASE WHEN t.id IS NOT NULL THEN t.claimed_by_user_id ELSE c.owner_user_id END) AS owner_user_id,
              CASE WHEN ${legacyEmailAppTicketSql()} THEN
                (SELECT m.direction FROM communication_messages m WHERE m.conversation_id=c.id
                  AND COALESCE(m.is_internal_note,0)=0 AND COALESCE(m.send_status,'sent') IN ('sent','received')
                  ORDER BY COALESCE(m.sent_at,m.created_at) DESC,m.id DESC LIMIT 1)
              ELSE (SELECT e.direction FROM support_ticket_email_messages e WHERE e.ticket_id=c.support_ticket_id
                AND (e.direction='inbound' OR e.send_status='sent')
                ORDER BY COALESCE(e.sent_at,e.created_at) DESC,e.id DESC LIMIT 1) END AS last_message_direction,
              i.owner_user_id AS inbox_owner_user_id,
              i.display_name AS inbox_display_name,
              i.from_email AS inbox_from_email,
              i.sender_identity_id, i.identity_key AS inbox_identity_key, i.kind AS inbox_kind,
              ${canonicalEmailStatusSql} AS status,
              t.status AS ticket_status, t.claimed_by_user_id AS ticket_claimed_by_user_id,
              u.first_name AS owner_first_name,
              u.last_name AS owner_last_name
       FROM communication_conversations c
       LEFT JOIN communication_inboxes i ON i.id = c.inbox_id
       LEFT JOIN support_tickets t ON t.id = c.support_ticket_id AND ${authoritativeConversationTicketSql()}
       LEFT JOIN users u ON u.id = (CASE WHEN t.id IS NOT NULL THEN t.claimed_by_user_id ELSE c.owner_user_id END)
       WHERE c.id = ?
       LIMIT 1`,
      [id]
    );
    return rows[0] || null;
  }

  static async findBySupportTicketId(ticketId) {
    const [rows] = await pool.execute(
      `SELECT * FROM communication_conversations WHERE support_ticket_id = ? LIMIT 1`,
      [ticketId]
    );
    return rows[0] || null;
  }

  static async findByExternalThreadId(agencyId, externalThreadId, inboxId = null) {
    if (!externalThreadId) return null;
    const [rows] = await pool.execute(
      `SELECT * FROM communication_conversations
       WHERE agency_id = ? AND external_thread_id = ?
         ${inboxId ? 'AND inbox_id = ?' : ''}
       LIMIT 1`,
      inboxId ? [agencyId, externalThreadId, inboxId] : [agencyId, externalThreadId]
    );
    return rows[0] || null;
  }

  static async create(data, executor = pool) {
    const [result] = await executor.execute(
      `INSERT INTO communication_conversations
       (agency_id, inbox_id, channel, subject, status, priority, owner_user_id, due_at, snoozed_until,
        starred, archived_at, support_ticket_id, last_message_at, last_message_preview, external_thread_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        data.agencyId ?? null,
        data.inboxId ?? null,
        data.channel || 'email',
        data.subject ?? null,
        data.status || 'new',
        data.priority || 'normal',
        data.ownerUserId ?? null,
        data.dueAt ?? null,
        data.snoozedUntil ?? null,
        data.starred ? 1 : 0,
        data.archivedAt ?? null,
        data.supportTicketId ?? null,
        data.lastMessageAt ?? null,
        data.lastMessagePreview ?? null,
        data.externalThreadId ?? null
      ]
    );
    return this.findById(result.insertId, executor);
  }

  static async update(id, updates = {}) {
    const map = {
      inboxId: 'inbox_id',
      subject: 'subject',
      status: 'status',
      priority: 'priority',
      ownerUserId: 'owner_user_id',
      dueAt: 'due_at',
      snoozedUntil: 'snoozed_until',
      snoozeRestoreUnread: 'snooze_restore_unread',
      starred: 'starred',
      archivedAt: 'archived_at',
      draftBody: 'draft_body',
      draftUpdatedAt: 'draft_updated_at',
      lastMessageAt: 'last_message_at',
      lastMessagePreview: 'last_message_preview',
      externalThreadId: 'external_thread_id',
      isSpam: 'is_spam'
    };
    const fields = [];
    const values = [];
    for (const [k, col] of Object.entries(map)) {
      if (updates[k] !== undefined) {
        fields.push(`${col} = ?`);
        let v = updates[k];
        if (k === 'starred' || k === 'isSpam' || k === 'snoozeRestoreUnread') v = v ? 1 : 0;
        values.push(v);
      }
    }
    if (!fields.length) return this.findById(id);
    values.push(id);
    await pool.execute(`UPDATE communication_conversations SET ${fields.join(', ')} WHERE id = ?`, values);
    return this.findById(id);
  }

  static async list({
    agencyId,
    linkedClientIds = null,
    inboxId = null,
    channel = null,
    status = null,
    filter = 'all',
    ownerUserId = null,
    q = null,
    fromEmail = null,
    hasAttachment = null,
    dateFrom = null,
    dateTo = null,
    limit = 50,
    offset = 0,
    userId = null,
    includeHeld = false,
    unknownOnly = false, canReviewUnknown = false,
    isAdminViewer = false,
    /** When set (non-admin feeds), only personal inbox + assigned-to-user threads. */
    scopeToUserId = null,
    groupInboxIds = [], allowedGroupInboxIds = [], schoolGroupInboxIds = [], groupOnly = false, excludeGroup = false,
    category = null, sort = 'newest', reviewBefore = null, schoolGroupsOnly = false, claimState = null, includeGlobal = true, hideSupportReminderSms = false, feedCursor = null
  } = {}) {
    if ((unknownOnly || filter === 'unknown') && !canReviewUnknown) throw Object.assign(new Error('Unknown-sender review requires current support access in this organization.'), { status: 403 });
    const where = ['c.archived_at IS NULL', 'COALESCE(c.is_spam, 0) = 0'];
    if (!canReviewUnknown) where.push('NOT EXISTS (SELECT 1 FROM communication_routing_assignments routing_hold WHERE routing_hold.conversation_id=c.id AND routing_hold.agency_id=c.agency_id AND routing_hold.needs_review=1)');
    if (hideSupportReminderSms) where.push(`NOT ${supportReminderSmsConversationSql}`);
    const params = [];
    if(Array.isArray(linkedClientIds)){
      const ids=[...new Set(linkedClientIds.map(Number).filter(id=>Number.isSafeInteger(id)&&id>0))];
      if(!ids.length)where.push('FALSE');
      else {where.push(`EXISTS (SELECT 1 FROM communication_links chart_link WHERE chart_link.conversation_id=c.id AND chart_link.entity_type='client' AND chart_link.entity_id IN (${ids.map(()=>'?').join(',')}))`);params.push(...ids);}
    }
    const groupSql = groupEmailConversationSql({ groupInboxIds, allowedGroupInboxIds, userId });
    const policy = messageInboxPolicySql({ userId, schoolGroupInboxIds, materializedEvidence: true });
    if (userId) where.push(resolvedMailboxVisibilitySql(userId, 'i'));
    const reviewCategory = INBOX_REVIEW_CATEGORIES.includes(category) ? category : null;
    if (category === CLAIMED_TICKET_NOTICE_CATEGORY) {
      // Compatibility URL for assigned work includes read and unread email.
      where.push(claimedTicketEmailSql);
    }
    let categoryPredicate = reviewCategory ? `${policy.category}='${reviewCategory}'` : policy.correspondence;
    if (reviewCategory === 'enrollment_packets' && !reviewBefore) {
      // Ordinary school correspondence with this subject remains in the inbox.
      categoryPredicate = `(${categoryPredicate} OR (${policy.correspondence} AND ${schoolGroupConversationSql}
        AND LOWER(TRIM(c.subject))='registration packet'))`;
    }
    where.push(categoryPredicate);
    if (reviewCategory && reviewBefore) { where.push('COALESCE(c.last_message_at,c.created_at) <= ?'); params.push(reviewBefore); }
    where.push(groupSql.access);
    if (groupOnly) where.push(groupSql.isGroup);
    if (schoolGroupsOnly) where.push(schoolGroupConversationSql);
    if (filter === 'tickets') where.push("t.id IS NOT NULL AND t.status NOT IN ('closed','resolved','done')");
    if (excludeGroup) where.push(`NOT (${groupSql.isGroup})`);
    if (claimState === 'claimed') where.push('t.claimed_by_user_id IS NOT NULL');
    if (claimState === 'unclaimed') where.push('t.id IS NOT NULL AND t.claimed_by_user_id IS NULL');
    if (agencyId != null) {
      where.push(includeGlobal ? '(c.agency_id = ? OR c.agency_id IS NULL)' : 'c.agency_id = ?');
      params.push(agencyId);
    }
    // Already-received mail stays readable, including legacy availability holds.
    if (unknownOnly) {
      where.push('COALESCE(c.is_unknown_sender, 0) = 1');
    } else if (filter !== 'unknown') {
      // Every ordinary feed hides unknown senders; review is a separate restricted queue.
      where.push('COALESCE(c.is_unknown_sender, 0) = 0');
    }
    if (filter === 'unknown') {
      where.push('COALESCE(c.is_unknown_sender, 0) = 1');
    }
    // Providers/staff must not see shared messages@ / tickets unless assigned or in their App inbox
    if (scopeToUserId) {
      const includeSentSms = filter === 'sent' && (!channel || ['all', 'sms'].includes(channel));
      where.push(`(
        (CASE WHEN t.id IS NOT NULL THEN t.claimed_by_user_id ELSE c.owner_user_id END) = ?
        ${groupSql.personalScopeExtension}
        OR ${assignedSmsConversationSql}
        ${includeSentSms ? `OR ${sentSmsConversationSql}` : ''}
        OR (i.id IS NOT NULL AND COALESCE(i.owner_user_id,i.inferred_owner_user_id) = ?)
      )`);
      where.push(`(c.inbox_id IS NULL OR NOT EXISTS (SELECT 1 FROM communication_inboxes private_box WHERE private_box.id=c.inbox_id AND private_box.kind='personal' AND private_box.owner_user_id <> ?))`);
      params.push(scopeToUserId, scopeToUserId, scopeToUserId, scopeToUserId);
      if (includeSentSms) params.push(scopeToUserId);
      params.push(scopeToUserId, scopeToUserId);
    }
    if (inboxId) {
      where.push('c.inbox_id = ?');
      params.push(inboxId);
    }
    if (channel && channel !== 'all') {
      if (channel === 'call') {
        where.push(`c.channel IN ('call', 'voicemail')`);
      } else {
        where.push('c.channel = ?');
        params.push(channel);
      }
    }
    if (status) {
      where.push(`${canonicalEmailStatusSql} = ?`);
      params.push(status);
    }
    if (ownerUserId) {
      where.push('(CASE WHEN t.id IS NOT NULL THEN t.claimed_by_user_id ELSE c.owner_user_id END) = ?');
      params.push(ownerUserId);
    }

    const from = String(fromEmail || '').trim().toLowerCase();
    if (from) {
      where.push(`EXISTS (
        SELECT 1 FROM communication_participants p
        WHERE p.conversation_id = c.id AND LOWER(p.email) LIKE ?
      )`);
      params.push(`%${from.replace(/[%_]/g, '')}%`);
    }

    if (hasAttachment === true || hasAttachment === '1' || hasAttachment === 1) {
      where.push(`EXISTS (
        SELECT 1 FROM communication_messages m
        JOIN communication_attachments a ON a.message_id = m.id
        WHERE m.conversation_id = c.id
      )`);
    } else if (hasAttachment === false || hasAttachment === '0' || hasAttachment === 0) {
      where.push(`NOT EXISTS (
        SELECT 1 FROM communication_messages m
        JOIN communication_attachments a ON a.message_id = m.id
        WHERE m.conversation_id = c.id
      )`);
    }

    if (dateFrom) {
      where.push('COALESCE(c.last_message_at, c.created_at) >= ?');
      params.push(new Date(dateFrom));
    }
    if (dateTo) {
      where.push('COALESCE(c.last_message_at, c.created_at) <= ?');
      params.push(new Date(dateTo));
    }

    const query = String(q || '').trim();
    if (query) {
      // Supports keywords plus structured prefixes: from:, subject:, file:
      let keyword = query;
      const fromMatch = query.match(/\bfrom:(\S+)/i);
      const subjectMatch = query.match(/\bsubject:(\S+)/i);
      const fileMatch = query.match(/\bfile:(\S+)/i);
      if (fromMatch && !from) {
        where.push(`EXISTS (
          SELECT 1 FROM communication_participants p
          WHERE p.conversation_id = c.id AND LOWER(p.email) LIKE ?
        )`);
        params.push(`%${fromMatch[1].toLowerCase().replace(/[%_]/g, '')}%`);
        keyword = keyword.replace(fromMatch[0], ' ').trim();
      }
      if (subjectMatch) {
        where.push('c.subject LIKE ?');
        params.push(`%${subjectMatch[1].replace(/[%_]/g, '')}%`);
        keyword = keyword.replace(subjectMatch[0], ' ').trim();
      }
      if (fileMatch) {
        where.push(`EXISTS (
          SELECT 1 FROM communication_messages m
          JOIN communication_attachments a ON a.message_id = m.id
          WHERE m.conversation_id = c.id AND a.filename LIKE ?
        )`);
        params.push(`%${fileMatch[1].replace(/[%_]/g, '')}%`);
        keyword = keyword.replace(fileMatch[0], ' ').trim();
      }

      if (keyword) {
        const like = `%${keyword.replace(/[%_]/g, '')}%`;
        where.push(`(
          c.subject LIKE ?
          OR c.last_message_preview LIKE ?
          OR EXISTS (
            SELECT 1 FROM communication_participants p
            WHERE p.conversation_id = c.id
              AND (p.email LIKE ? OR p.display_name LIKE ?)
          )
          OR EXISTS (
            SELECT 1 FROM communication_messages m
            WHERE m.conversation_id = c.id
              AND (m.body_text LIKE ? OR m.subject LIKE ?)
              AND (m.send_status IS NULL OR m.send_status <> 'cancelled')
          )
          OR EXISTS (
            SELECT 1 FROM communication_messages m
            JOIN communication_attachments a ON a.message_id = m.id
            WHERE m.conversation_id = c.id AND a.filename LIKE ?
          )
        )`);
        params.push(like, like, like, like, like, like, like);
      }
    }

    const now = new Date();
    if (filter === 'needs_reply') {
      where.push(`${canonicalEmailStatusSql} IN ('new', 'needs_reply')`);
      where.push('(c.snoozed_until IS NULL OR c.snoozed_until <= ?)');
      params.push(now);
    } else if (filter === 'unread' && userId && reviewCategory) {
      // Review is attached to the notice itself, including historical app sends
      // that have no inbound copy. It is independent of email unread/snooze.
      where.push(`NOT EXISTS (SELECT 1 FROM communication_conversation_reads nr
        WHERE nr.conversation_id=c.id AND nr.user_id=?
          AND nr.last_read_at>=COALESCE(c.last_message_at,c.created_at) AND COALESCE(nr.forced_unread,0)=0)`);
      params.push(userId);
    } else if (filter === 'unread' && userId) {
      if (!reviewCategory) where.push(`NOT (${policy.schoolAutoRead})`);
      // Unread = inbound you haven't seen, OR explicitly Mark unread (forced_unread).
      where.push(personalConversationUnreadSql(userId));
      // Actively snoozed mail leaves Unread until it wakes
      where.push('(c.snoozed_until IS NULL OR c.snoozed_until <= ?)');
      // Unknown senders live only in the Unknown Senders folder
      where.push('COALESCE(c.is_unknown_sender, 0) = 0');
      params.push(now);
    } else if (filter === 'sent' && userId) {
      const sentMail = `EXISTS (SELECT 1 FROM communication_messages sent_message
        WHERE sent_message.conversation_id=c.id AND sent_message.direction='outbound'
        AND sent_message.author_user_id=? AND COALESCE(sent_message.send_status,'sent')='sent')`;
      if (channel === 'sms') {
        where.push(sentSmsConversationSql);
        params.push(userId);
      } else if (!channel || channel === 'all') {
        where.push(`(${sentMail} OR ${sentSmsConversationSql})`);
        params.push(userId, userId);
      } else {
        where.push(sentMail);
        params.push(userId);
      }
    } else if (filter === 'starred') {
      where.push('c.starred = 1');
    } else if (filter === 'snoozed') {
      where.push('c.snoozed_until IS NOT NULL AND c.snoozed_until > ?');
      params.push(now);
    } else if (filter === 'assigned' && userId) {
      where.push('(CASE WHEN t.id IS NOT NULL THEN t.claimed_by_user_id ELSE c.owner_user_id END) = ?');
      params.push(userId);
    } else if (filter === 'drafts' || filter === 'draft') {
      // Unsent compose only — leftover draft_body after a send must not keep the thread here.
      where.push(`c.draft_body IS NOT NULL AND TRIM(c.draft_body) <> ''
        AND (c.last_message_at IS NULL OR c.draft_updated_at IS NULL OR c.draft_updated_at > c.last_message_at)`);
    } else if (filter === 'waiting') {
      where.push(`${canonicalEmailStatusSql} = 'waiting_on_them'`);
    } else if (filter === 'follow_up') {
      where.push(`(${canonicalEmailStatusSql} = 'follow_up' OR (c.due_at IS NOT NULL AND c.due_at <= ? AND ${canonicalEmailStatusSql} <> 'resolved'))`);
      params.push(now);
    } else if (filter === 'all' || filter === 'inbox' || !filter) {
      // Inbox keeps snoozed rows visible (with a snooze icon in the UI).
      // Other smart filters (needs_reply, etc.) still hide active snoozes above.
    } else {
      // default active smart views: hide future-snoozed
      where.push('(c.snoozed_until IS NULL OR c.snoozed_until <= ?)');
      params.push(now);
    }

    const activitySql = 'COALESCE(c.last_message_at,c.updated_at,c.created_at)';
    const feedBoundary = messageFeedBoundary(feedCursor, 1, activitySql, 'c.id', sort === 'oldest');
    const lim = Math.min(Math.max(Number(limit) || 50, 1), 200);
    const off = Math.max(Number(offset) || 0, 0);

    // Apply all non-classification filters before scanning message evidence.
    // Keep the materialized snapshot narrow; bodies/previews are hydrated only
    // for the selected page. Authorization is evaluated once in this statement.
    const accessWhere = where.filter(condition => condition !== categoryPredicate);
    // Authorize, classify and paginate before hydrating sender/preview subqueries.
    // The statement snapshot and returned conversation fields remain unchanged.
    const pageNeedsContextJoins = reviewCategory === 'enrollment_packets' && !reviewBefore;
    const [rows] = await communicationReadQuery(pool,
      `WITH ${mailboxAccessCteSql({ agencyId, includeGlobal })},
       authorized_conversations AS (SELECT c.id,c.agency_id,c.inbox_id,c.channel,c.subject,
         c.external_thread_id,c.support_ticket_id,c.last_message_at,c.updated_at,c.created_at
         FROM communication_conversations c
         LEFT JOIN mailbox_access i ON i.id=c.inbox_id
         LEFT JOIN support_tickets t ON t.id=c.support_ticket_id AND ${authoritativeConversationTicketSql()}
         WHERE ${accessWhere.join(' AND ')} ${feedBoundary.sql}
         LIMIT 18446744073709551615), ${messageInboxPolicyCteSql()}, page_conversations AS (
         SELECT c.id FROM authorized_conversations c
         LEFT JOIN inbox_policy_matches inbox_policy ON inbox_policy.conversation_id=c.id
         ${pageNeedsContextJoins ? `LEFT JOIN mailbox_access i ON i.id=c.inbox_id LEFT JOIN support_tickets t ON t.id=c.support_ticket_id AND ${authoritativeConversationTicketSql()}` : ''}
         WHERE ${categoryPredicate}
         ORDER BY ${activitySql} ${sort === 'oldest' ? 'ASC' : 'DESC'}, c.id ${sort === 'oldest' ? 'ASC' : 'DESC'}
         LIMIT ${lim} OFFSET ${off}
       )
       SELECT /*+ MAX_EXECUTION_TIME(12000) */ c.*,
              ${conversationTicketRelationshipSql()} AS ticket_relationship,
              ${policy.category} AS message_category, (${policy.schoolAutoRead}) AS school_auto_read,
              (CASE WHEN t.id IS NOT NULL THEN t.claimed_by_user_id ELSE c.owner_user_id END) AS owner_user_id,
              ${canonicalEmailStatusSql} AS status,
              t.status AS ticket_status, t.claimed_by_user_id AS ticket_claimed_by_user_id,
              (${groupSql.unread}) AS group_ticket_unread,
              (${personalConversationUnreadSql(userId)}) AS personal_is_unread,
              (SELECT m.from_json FROM communication_messages m
               WHERE m.conversation_id = c.id AND COALESCE(m.is_internal_note, 0) = 0
                 AND (m.send_status IS NULL OR m.send_status IN ('sent','received'))
               ORDER BY COALESCE(m.sent_at, m.created_at) DESC, m.id DESC LIMIT 1
              ) AS last_sender_json,
              CASE WHEN t.id IS NOT NULL THEN
                (SELECT e.direction FROM support_ticket_email_messages e WHERE e.ticket_id=t.id
                  AND (e.direction='inbound' OR e.send_status='sent')
                  ORDER BY COALESCE(e.sent_at,e.created_at) DESC,e.id DESC LIMIT 1)
              ELSE (SELECT m.direction FROM communication_messages m
               WHERE m.conversation_id = c.id AND COALESCE(m.is_internal_note, 0) = 0
                 AND (m.send_status IS NULL OR m.send_status IN ('sent','received'))
               ORDER BY COALESCE(m.sent_at, m.created_at) DESC, m.id DESC LIMIT 1
              ) END AS last_message_direction,
              (SELECT m.from_json FROM communication_messages m
               WHERE m.conversation_id = c.id AND m.direction = 'inbound'
                 AND COALESCE(m.is_internal_note, 0) = 0
                 AND (m.send_status IS NULL OR m.send_status NOT IN ('cancelled'))
               ORDER BY COALESCE(m.sent_at, m.created_at) DESC, m.id DESC LIMIT 1
              ) AS last_inbound_sender_json,
              i.owner_user_id AS inbox_owner_user_id,
              i.display_name AS inbox_display_name,
              i.from_email AS inbox_from_email,
              i.identity_key AS inbox_identity_key, i.kind AS inbox_kind,
              u.first_name AS owner_first_name,
              u.last_name AS owner_last_name,
              (
                SELECT p.display_name FROM communication_participants p
                WHERE p.conversation_id = c.id AND p.is_primary = 1
                ORDER BY p.id ASC LIMIT 1
              ) AS primary_participant_name,
              (
                SELECT p.email FROM communication_participants p
                WHERE p.conversation_id = c.id AND p.is_primary = 1
                ORDER BY p.id ASC LIMIT 1
              ) AS primary_participant_email
              ${userId ? `, (
                SELECT r.last_read_at FROM communication_conversation_reads r
                WHERE r.conversation_id = c.id AND r.user_id = ${Number(userId)}
                LIMIT 1
              ) AS last_read_at,
              (
                SELECT COALESCE(r.forced_unread, 0) FROM communication_conversation_reads r
                WHERE r.conversation_id = c.id AND r.user_id = ${Number(userId)}
                LIMIT 1
              ) AS forced_unread,
              CASE WHEN c.channel='sms' THEN ${latestInboundSmsAtSql} ELSE (
                SELECT COALESCE(m.sent_at, m.created_at)
                FROM communication_messages m
                WHERE m.conversation_id = c.id
                  AND m.direction = 'inbound'
                  AND COALESCE(m.is_internal_note, 0) = 0
                  AND (m.send_status IS NULL OR m.send_status NOT IN ('cancelled'))
                ORDER BY COALESCE(m.sent_at, m.created_at) DESC, m.id DESC
                LIMIT 1
              ) END AS last_inbound_at,
              (
                SELECT LEFT(COALESCE(m.body_text, m.subject, ''), 240)
                FROM communication_messages m
                WHERE m.conversation_id = c.id
                  AND m.direction = 'inbound'
                  AND COALESCE(m.is_internal_note, 0) = 0
                  AND (m.send_status IS NULL OR m.send_status NOT IN ('cancelled'))
                ORDER BY COALESCE(m.sent_at, m.created_at) DESC, m.id DESC
                LIMIT 1
              ) AS last_inbound_preview` : ''}
       FROM page_conversations page JOIN communication_conversations c ON c.id=page.id
       LEFT JOIN inbox_policy_matches inbox_policy ON inbox_policy.conversation_id=c.id
       LEFT JOIN mailbox_access i ON i.id = c.inbox_id
       LEFT JOIN support_tickets t ON t.id = c.support_ticket_id AND ${authoritativeConversationTicketSql()}
       LEFT JOIN users u ON u.id = (CASE WHEN t.id IS NOT NULL THEN t.claimed_by_user_id ELSE c.owner_user_id END)
       ORDER BY ${activitySql} ${sort === 'oldest' ? 'ASC' : 'DESC'}, c.id ${sort === 'oldest' ? 'ASC' : 'DESC'}` ,
      [...params, ...feedBoundary.params]
    );

    return rows.map((r) => {
      const snoozedUntil = r.snoozed_until ? new Date(r.snoozed_until) : null;
      const isSnoozed = !!(snoozedUntil && snoozedUntil > now);
      return {
        ...r,
        starred: !!r.starred,
        is_spam: !!r.is_spam,
        is_snoozed: isSnoozed,
        snoozed_until: r.snoozed_until || null,
        is_review_notice: INBOX_REVIEW_CATEGORIES.includes(r.message_category),
        is_unread: INBOX_REVIEW_CATEGORIES.includes(r.message_category)
          ? !!userId && (Number(r.forced_unread || 0) === 1 || !r.last_read_at || new Date(r.last_read_at) < new Date(r.last_message_at || r.created_at))
          : !!userId && !Number(r.school_auto_read) && !isSnoozed && !!Number(r.personal_is_unread)
      };
    });
  }

  /**
   * When snooze windows end, clear snooze and restore unread for the viewer (or everyone).
   */
  static async wakeExpiredSnoozes({ agencyId = null, userId = null } = {}) {
    const now = new Date();
    const where = [
      'COALESCE(snooze_restore_unread, 0) = 1',
      'snoozed_until IS NOT NULL',
      'snoozed_until <= ?'
    ];
    const params = [now];
    if (agencyId != null) {
      where.push('(agency_id = ? OR agency_id IS NULL)');
      params.push(agencyId);
    }
    let rows = [];
    try {
      const [found] = await pool.execute(
        `SELECT id FROM communication_conversations WHERE ${where.join(' AND ')} LIMIT 200`,
        params
      );
      rows = found || [];
    } catch (e) {
      // Column may not exist until migration 1375 runs
      if (e?.code === 'ER_BAD_FIELD_ERROR') return 0;
      throw e;
    }
    for (const r of rows) {
      const cid = Number(r.id);
      if (!cid) continue;
      try {
        if (userId) {
          await this.markUnread(cid, userId);
        } else {
          await pool.execute(
            `DELETE FROM communication_conversation_reads WHERE conversation_id = ?`,
            [cid]
          );
        }
        await pool.execute(
          `UPDATE communication_conversations
           SET snoozed_until = NULL, snooze_restore_unread = 0
           WHERE id = ?`,
          [cid]
        );
      } catch (e) {
        console.warn('[wakeExpiredSnoozes]', cid, e?.message || e);
      }
    }
    return rows.length;
  }

  static async attentionSummary({ agencyId, userId, scopeToUserId = null, groupInboxIds = [], allowedGroupInboxIds = [], schoolGroupInboxIds = [], channel, inboxId, claimState, groupOnly, excludeGroup, includeGlobal = true, hideSupportReminderSms = false, unreadOnly = false, canReviewUnknown = false } = {}) {
    const groupSql = groupEmailConversationSql({ groupInboxIds, allowedGroupInboxIds, userId });
    const policy = messageInboxPolicySql({ userId, schoolGroupInboxIds, materializedEvidence: true });
    const where = ['c.archived_at IS NULL', 'COALESCE(c.is_spam,0)=0', groupSql.access, resolvedMailboxVisibilitySql(userId, 'i')];
    if (!canReviewUnknown) where.push('COALESCE(c.is_unknown_sender,0)=0',
      'NOT EXISTS (SELECT 1 FROM communication_routing_assignments routing_hold WHERE routing_hold.conversation_id=c.id AND routing_hold.agency_id=c.agency_id AND routing_hold.needs_review=1)');
    if (hideSupportReminderSms) where.push(`NOT ${supportReminderSmsConversationSql}`);
    const params = [];
    if (agencyId != null) { where.push(includeGlobal ? '(c.agency_id=? OR c.agency_id IS NULL)' : 'c.agency_id=?'); params.push(agencyId); }
    if (channel && channel !== 'all') {
      if (channel === 'calls') where.push("c.channel IN ('call','voicemail')");
      else { where.push('c.channel=?'); params.push(channel); }
    }
    if (inboxId) { where.push('c.inbox_id=?'); params.push(inboxId); }
    if (groupOnly) where.push(groupSql.isGroup);
    if (excludeGroup) where.push(`NOT (${groupSql.isGroup})`);
    if (claimState === 'claimed') where.push('t.claimed_by_user_id IS NOT NULL');
    if (claimState === 'unclaimed') where.push('t.id IS NOT NULL AND t.claimed_by_user_id IS NULL');
    if (scopeToUserId) {
      where.push(`((CASE WHEN t.id IS NOT NULL THEN t.claimed_by_user_id ELSE c.owner_user_id END)=?
        ${groupSql.personalScopeExtension} OR ${assignedSmsConversationSql}
        OR (i.id IS NOT NULL AND COALESCE(i.owner_user_id,i.inferred_owner_user_id)=?))`);
      where.push(`(c.inbox_id IS NULL OR NOT EXISTS (SELECT 1 FROM communication_inboxes private_box WHERE private_box.id=c.inbox_id AND private_box.kind='personal' AND private_box.owner_user_id<>?))`);
      params.push(scopeToUserId,scopeToUserId,scopeToUserId,scopeToUserId,scopeToUserId,scopeToUserId);
    }
    if (unreadOnly) {
      // Navigation only needs unread correspondence. Apply the same unread and
      // access predicates before classifying historical notices, so read mail
      // never enters the expensive evidence scan. Do not cache viewer results.
      where.push('COALESCE(c.is_unknown_sender,0)=0',
        '(c.snoozed_until IS NULL OR c.snoozed_until<=NOW())',
        personalConversationUnreadSql(userId), `NOT (${policy.schoolAutoRead})`);
    }
    const noticeWhere = [...where];
    const accessible = `(SELECT c.id,c.agency_id,c.inbox_id,c.channel,${canonicalEmailStatusSql} AS status,c.starred,c.snoozed_until,c.is_unknown_sender,c.owner_user_id,c.support_ticket_id,c.due_at,c.last_message_at,c.created_at,c.external_thread_id,c.subject FROM communication_conversations c
      LEFT JOIN mailbox_access i ON i.id=c.inbox_id
      LEFT JOIN support_tickets t ON t.id=c.support_ticket_id AND ${authoritativeConversationTicketSql()}
      WHERE ${noticeWhere.join(' AND ')} LIMIT 18446744073709551615)`;
    // The accessible derived table enforces every visibility predicate first.
    // A single statement shares classification between badges and notice counts.
    // Only required conversation columns enter the materialized read snapshot.
    // LIMIT prevents MySQL merging the flags back into the outer SUMs, which
    // otherwise rerun correlated unread checks for every badge on each row.
    const uid = Number.isSafeInteger(Number(userId)) && Number(userId) > 0 ? Number(userId) : 0;
    const classification = `WITH ${mailboxAccessCteSql({ agencyId, includeGlobal })}, authorized_conversations AS ${accessible}, ${messageInboxPolicyCteSql()}, classified_conversations AS (
        SELECT c.*,${policy.category} AS inbox_read_category
        FROM authorized_conversations c LEFT JOIN inbox_policy_matches inbox_policy ON inbox_policy.conversation_id=c.id
        LIMIT 18446744073709551615
      )`;
    if (unreadOnly) {
      const [rows] = await communicationReadQuery(pool, `${classification}
        SELECT /*+ MAX_EXECUTION_TIME(12000) */
          CASE WHEN ${groupSql.isGroup} THEN 'group' ELSE c.channel END AS channel,
          COUNT(*) AS unread_count
        FROM classified_conversations c
        WHERE c.inbox_read_category='correspondence'
        GROUP BY CASE WHEN ${groupSql.isGroup} THEN 'group' ELSE c.channel END`, params);
      const unreadByChannel = Object.fromEntries(rows.map(row => [row.channel, Number(row.unread_count)]));
      return { unread: Object.values(unreadByChannel).reduce((total, count) => total + count, 0), unreadByChannel };
    }
    const [rows] = await communicationReadQuery(pool,`${classification}
      SELECT /*+ MAX_EXECUTION_TIME(12000) */ inbox_id,channel,inbox_read_category AS category,COUNT(*) AS total,
      SUM(notice_unread AND NOT unknown_sender) AS notice_unread_count,
      SUM(is_unread AND NOT unknown_sender) AS unread_count,SUM(is_unread AND is_group AND NOT unknown_sender) AS group_unread,
      SUM(is_unread AND is_school AND NOT unknown_sender) AS school_unread,SUM(needs_reply AND NOT unknown_sender) AS needs_reply,
      SUM(waiting AND NOT unknown_sender) AS waiting,SUM(follow_up AND NOT unknown_sender) AS follow_up,SUM(assigned AND status<>'resolved' AND NOT unknown_sender) AS assigned,
      SUM(unknown_sender) AS unknown_sender,SUM(snoozed AND NOT unknown_sender) AS snoozed,
      SUM(is_unread AND assigned) AS unread_assigned,SUM(is_unread AND starred) AS unread_starred,
      SUM(is_unread AND needs_reply) AS unread_needs_reply,SUM(is_unread AND waiting) AS unread_waiting,
      SUM(is_unread AND follow_up) AS unread_follow_up,SUM(is_unread AND unknown_sender) AS unread_unknown,
      SUM(is_unread AND open_ticket) AS unread_tickets,
      SUM(claimed_ticket AND NOT unknown_sender) AS claimed_ticket_notices
      FROM (SELECT c.inbox_id,c.inbox_read_category,
        (CASE WHEN c.inbox_read_category IN ('provider_assignments','enrollment_packets','email_notifications') THEN NOT EXISTS
          (SELECT 1 FROM communication_conversation_reads nr WHERE nr.conversation_id=c.id AND nr.user_id=${uid}
            AND nr.last_read_at>=COALESCE(c.last_message_at,c.created_at) AND COALESCE(nr.forced_unread,0)=0) ELSE 0 END) AS notice_unread,
        CASE WHEN ${groupSql.isGroup} THEN 'group' ELSE c.channel END AS channel,c.status,COALESCE(c.starred,0) AS starred,
        (${groupSql.isGroup}) AS is_group,(CASE WHEN c.inbox_read_category='correspondence' THEN (${schoolGroupConversationSql}) ELSE 0 END) AS is_school,
        (c.snoozed_until IS NOT NULL AND c.snoozed_until>NOW()) AS snoozed,
        (COALESCE(c.is_unknown_sender,0)=1) AS unknown_sender,
        ((CASE WHEN t.id IS NOT NULL THEN t.claimed_by_user_id ELSE c.owner_user_id END)=${uid}) AS assigned,
        (c.status IN ('new','needs_reply') AND (c.snoozed_until IS NULL OR c.snoozed_until<=NOW())) AS needs_reply,
        (c.status='waiting_on_them') AS waiting,
        ((c.status='follow_up' OR (c.due_at IS NOT NULL AND c.due_at<=NOW())) AND c.status<>'resolved' AND (c.snoozed_until IS NULL OR c.snoozed_until<=NOW())) AS follow_up,
        (t.id IS NOT NULL AND t.status NOT IN ('closed','resolved','done')) AS open_ticket,
        ${claimedTicketEmailSql} AS claimed_ticket,
        (CASE WHEN c.inbox_read_category='correspondence' THEN ((${personalConversationUnreadSql(userId)}) AND NOT (${policy.schoolAutoRead}) AND (c.snoozed_until IS NULL OR c.snoozed_until<=NOW())) ELSE 0 END) AS is_unread
        FROM classified_conversations c
        LEFT JOIN mailbox_access i ON i.id=c.inbox_id
        LEFT JOIN support_tickets t ON t.id=c.support_ticket_id AND ${authoritativeConversationTicketSql()}
        WHERE c.inbox_read_category IN ('correspondence','provider_assignments','enrollment_packets','email_notifications')
        LIMIT 18446744073709551615) visible
      GROUP BY inbox_id,channel,inbox_read_category`,params);
    const summary = { needsAttention:0,waitingOnOthers:0,followUpsDue:0,assignedToYou:0,unknownSenders:0,snoozed:0,unread:0,
      unreadByInbox:{},unreadByChannel:{},unknownByInbox:{},unknownByChannel:{},claimedTicketNoticesByInbox:{},claimedTicketNoticesByChannel:{},unreadViews:{all:0,unread:0,assigned:0,starred:0,snoozed:0,needs_reply:0,waiting:0,follow_up:0,unknown:0,tickets:0,group_email:0,school_groups:0},channels:{all:0} };
    summary.reviewByCategory = Object.fromEntries(INBOX_REVIEW_CATEGORIES.map(category => [category, 0]));
    for (const row of rows) {
      if (INBOX_REVIEW_CATEGORIES.includes(row.category)) {
        summary.reviewByCategory[row.category] += Number(row.notice_unread_count || 0);
        continue;
      }
      const n = key => Number(row[key] || 0), unread = n('unread_count');
      summary.unread += unread;
      summary.channels.all += n('total');
      summary.channels[row.channel] = (summary.channels[row.channel] || 0) + n('total');
      summary.unreadByChannel[row.channel] = (summary.unreadByChannel[row.channel] || 0) + unread;
      summary.unknownByChannel[row.channel] = (summary.unknownByChannel[row.channel] || 0) + n('unknown_sender');
      const claimed = n('claimed_ticket_notices');
      summary.claimedTicketNoticesByChannel[row.channel] = (summary.claimedTicketNoticesByChannel[row.channel] || 0) + claimed;
      if (row.inbox_id != null) {
        summary.unreadByInbox[row.inbox_id] = (summary.unreadByInbox[row.inbox_id] || 0) + unread;
        summary.unknownByInbox[row.inbox_id] = (summary.unknownByInbox[row.inbox_id] || 0) + n('unknown_sender');
        summary.claimedTicketNoticesByInbox[row.inbox_id] = (summary.claimedTicketNoticesByInbox[row.inbox_id] || 0) + claimed;
      }
      for (const [target,key] of Object.entries({needsAttention:'needs_reply',waitingOnOthers:'waiting',followUpsDue:'follow_up',assignedToYou:'assigned',unknownSenders:'unknown_sender',snoozed:'snoozed'})) summary[target] += n(key);
      for (const key of ['assigned','starred','needs_reply','waiting','follow_up','unknown','tickets']) summary.unreadViews[key] += n('unread_'+key);
      summary.unreadViews.group_email += n('group_unread'); summary.unreadViews.school_groups += n('school_unread');
    }
    summary.unreadViews.all=summary.unread;
    summary.unreadViews.unread=summary.unread;
    return summary;
  }

  /** Batched multi-organization unread correspondence summary.
   * Executes mailboxAccessCteSql and messageInboxPolicyCteSql once across all
   * authorized organizations while preserving per-organization reviewer roles,
   * group-inbox scopes, personal-mailbox privacy, and single global partition. */
  static async attentionSummaryBatch({
    agencyIds = [],
    canReviewUnknownAgencyIds = [],
    userId,
    scopeToUserId = null,
    groupInboxIds = [],
    allowedGroupInboxIds = [],
    schoolGroupInboxIds = [],
    includeGlobal = true,
    hideSupportReminderSms = false
  } = {}) {
    const ids = [...new Set((agencyIds || []).map(Number).filter(n => Number.isSafeInteger(n) && n > 0))].sort((a, b) => a - b);
    if (!ids.length) return { unread: 0, unreadByChannel: {} };
    const reviewerIds = [...new Set((canReviewUnknownAgencyIds || []).map(Number).filter(n => ids.includes(n)))].sort((a, b) => a - b);
    const groupSql = groupEmailConversationSql({ groupInboxIds, allowedGroupInboxIds, userId });
    const policy = messageInboxPolicySql({ userId, schoolGroupInboxIds, materializedEvidence: true });
    const where = [
      'c.archived_at IS NULL',
      'COALESCE(c.is_spam,0)=0',
      'COALESCE(c.is_unknown_sender,0)=0',
      groupSql.access,
      resolvedMailboxVisibilitySql(userId, 'i'),
      // A narrowed CTE must not turn a real out-of-scope mailbox into a missing
      // mailbox. Also fail closed if a mismatched reference appears after the
      // pre-check. The next snapshot can take the appropriate exceptional path.
      `(c.inbox_id IS NULL OR (i.id IS NOT NULL AND i.agency_id <=> c.agency_id)
        OR (i.id IS NULL AND NOT EXISTS (SELECT 1 FROM communication_inboxes actual_box WHERE actual_box.id=c.inbox_id)))`
    ];
    if (reviewerIds.length === 0) {
      where.push('NOT EXISTS (SELECT 1 FROM communication_routing_assignments routing_hold WHERE routing_hold.conversation_id=c.id AND routing_hold.agency_id=c.agency_id AND routing_hold.needs_review=1)');
    } else if (reviewerIds.length < ids.length) {
      where.push(`(c.agency_id IN (${reviewerIds.join(',')}) OR NOT EXISTS (SELECT 1 FROM communication_routing_assignments routing_hold WHERE routing_hold.conversation_id=c.id AND routing_hold.agency_id=c.agency_id AND routing_hold.needs_review=1))`);
    }
    if (hideSupportReminderSms) where.push(`NOT ${supportReminderSmsConversationSql}`);
    const params = [];
    const placeholders = ids.map(() => '?').join(',');
    where.push(includeGlobal ? `(c.agency_id IN (${placeholders}) OR c.agency_id IS NULL)` : `c.agency_id IN (${placeholders})`);
    params.push(...ids);
    if (scopeToUserId) {
      where.push(`((CASE WHEN t.id IS NOT NULL THEN t.claimed_by_user_id ELSE c.owner_user_id END)=?
        ${groupSql.personalScopeExtension} OR ${assignedSmsConversationSql}
        OR (i.id IS NOT NULL AND COALESCE(i.owner_user_id,i.inferred_owner_user_id)=?))`);
      where.push(`(c.inbox_id IS NULL OR NOT EXISTS (SELECT 1 FROM communication_inboxes private_box WHERE private_box.id=c.inbox_id AND private_box.kind='personal' AND private_box.owner_user_id<>?))`);
      params.push(scopeToUserId, scopeToUserId, scopeToUserId, scopeToUserId, scopeToUserId, scopeToUserId);
    }
    where.push(
      '(c.snoozed_until IS NULL OR c.snoozed_until<=NOW())',
      personalConversationUnreadSql(userId),
      `NOT (${policy.schoolAutoRead})`
    );
    const accessible = `(SELECT c.id,c.agency_id,c.inbox_id,c.channel,${canonicalEmailStatusSql} AS status,c.starred,c.snoozed_until,c.is_unknown_sender,c.owner_user_id,c.support_ticket_id,c.due_at,c.last_message_at,c.created_at,c.external_thread_id,c.subject FROM communication_conversations c
      LEFT JOIN mailbox_access i ON i.id=c.inbox_id
      LEFT JOIN support_tickets t ON t.id=c.support_ticket_id AND ${authoritativeConversationTicketSql()}
      WHERE ${where.join(' AND ')} LIMIT 18446744073709551615)`;
    const classification = `WITH ${mailboxAccessCteSql({ agencyIds: ids, includeGlobal })}, authorized_conversations AS ${accessible}, ${messageInboxPolicyCteSql()}, classified_conversations AS (
        SELECT c.*,${policy.category} AS inbox_read_category
        FROM authorized_conversations c LEFT JOIN inbox_policy_matches inbox_policy ON inbox_policy.conversation_id=c.id
        LIMIT 18446744073709551615
      )`;
    const [rows] = await communicationReadQuery(pool, `${classification}
      SELECT /*+ MAX_EXECUTION_TIME(12000) */
        CASE WHEN ${groupSql.isGroup} THEN 'group' ELSE c.channel END AS channel,
        COUNT(*) AS unread_count
      FROM classified_conversations c
      WHERE c.inbox_read_category='correspondence'
      GROUP BY CASE WHEN ${groupSql.isGroup} THEN 'group' ELSE c.channel END`, params);
    const unreadByChannel = Object.fromEntries(rows.map(row => [row.channel, Number(row.unread_count)]));
    return { unread: Object.values(unreadByChannel).reduce((total, count) => total + count, 0), unreadByChannel };
  }

  static async markSmsReadThrough(conversationId, userId, messageLogId, { observedReadEpoch } = {}, database = pool) {
    return withReadEpoch(userId, observedReadEpoch,
      db => markSmsReadPosition({ conversationId, userId, messageLogId }, db), database);
  }

  static async markRead(conversationId, userId, { messageId, observedReadEpoch } = {}) {
    return withReadEpoch(userId, observedReadEpoch, async db => {
      // Missing messageId is a deliberate Mark read action. Reader opens pass
      // the exact position and epoch captured with their returned body.
      if (messageId === undefined) {
        const [[conversation]]=await db.execute('SELECT channel,agency_id,external_thread_id FROM communication_conversations WHERE id=?',[conversationId]);
        if(conversation?.channel==='sms' && !/^sms:(client|contact):\d+$/.test(conversation.external_thread_id||'')) {
          const [[lastSms]]=await db.execute(`SELECT MAX(id) AS id FROM message_logs WHERE agency_id=? AND sms_thread_key=? AND direction='INBOUND'`,[conversation.agency_id,conversation.external_thread_id]);
          return markSmsReadPosition({conversationId,userId,messageLogId:Number(lastSms?.id||0)},db);
        }
        const [[last]] = await db.execute(`SELECT MAX(id) AS id FROM communication_messages
          WHERE conversation_id=? AND COALESCE(send_status,'sent') NOT IN ('cancelled','preparing')`, [conversationId]);
        messageId = Number(last?.id || 0);
      }
      return markCommunicationReadThrough({ conversationId, userId, messageId }, db);
    });
  }

  static async markUnread(conversationId, userId) {
    return markUnreadEpoch(userId, async db => {
      await db.execute(`INSERT INTO communication_conversation_reads (conversation_id,user_id,last_read_at,forced_unread)
        VALUES (?,?,'1970-01-01 00:00:00',1) ON DUPLICATE KEY UPDATE forced_unread=1,last_read_at='1970-01-01 00:00:00'`,[conversationId,userId]);
      return {unread:true};
    });
  }

  static async listParticipants(conversationId) {
    const [rows] = await pool.execute(
      `SELECT * FROM communication_participants WHERE conversation_id = ? ORDER BY is_primary DESC, id ASC`,
      [conversationId]
    );
    return rows;
  }

  static async upsertParticipant(conversationId, data, executor = pool) {
    if (data.email) {
      const [existing] = await executor.execute(
        `SELECT id FROM communication_participants
         WHERE conversation_id = ? AND LOWER(email) = ? ORDER BY id ASC LIMIT 1`,
        [conversationId, String(data.email).trim().toLowerCase()]
      );
      if (existing[0]) return existing[0].id;
    }
    const [result] = await executor.execute(
      `INSERT INTO communication_participants
       (conversation_id, kind, email, display_name, linked_entity_type, linked_entity_id, is_primary)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [
        conversationId,
        data.kind || 'email',
        data.email ?? null,
        data.displayName ?? null,
        data.linkedEntityType ?? null,
        data.linkedEntityId ?? null,
        data.isPrimary ? 1 : 0
      ]
    );
    return result.insertId;
  }

  static async listLinks(conversationId) {
    const [rows] = await pool.execute(
      `SELECT * FROM communication_links WHERE conversation_id = ? ORDER BY id ASC`,
      [conversationId]
    );
    return rows;
  }

  static async upsertLink(conversationId, entityType, entityId, label = null) {
    await pool.execute(
      `INSERT INTO communication_links (conversation_id, entity_type, entity_id, label)
       VALUES (?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE label = COALESCE(VALUES(label), label)`,
      [conversationId, entityType, entityId, label]
    );
  }

  static async removeLink(conversationId, entityType, entityId) {
    await pool.execute(
      `DELETE FROM communication_links
       WHERE conversation_id = ? AND entity_type = ? AND entity_id = ?`,
      [conversationId, entityType, entityId]
    );
  }

  static async listMessages(conversationId, { limit = 200, beforeId = null } = {}) {
    const lim = Math.min(Math.max(Number(limit) || 200, 1), 500);
    const [rows] = await pool.execute(
      `SELECT m.*,
              u.first_name AS author_first_name,
              u.last_name AS author_last_name
       FROM communication_messages m
       LEFT JOIN users u ON u.id = m.author_user_id
       WHERE m.conversation_id = ?
         AND (m.send_status IS NULL OR m.send_status NOT IN ('cancelled', 'preparing'))
         ${Number.isSafeInteger(Number(beforeId)) && Number(beforeId) > 0 ? 'AND m.id < ' + Number(beforeId) : ''}
       ORDER BY m.id DESC
       LIMIT ${lim}`,
      [conversationId]
    );
    const messages = (await hydrateTicketMessageBodies(rows.reverse().map(mapMessage))).filter((m) => m.send_status !== 'cancelled');
    if (!messages.length) return messages;
    const ids = messages.map((m) => m.id);
    const [atts] = await pool.execute(
      `SELECT * FROM communication_attachments WHERE message_id IN (${ids.map(() => '?').join(',')})`,
      ids
    );
    const byMsg = new Map();
    for (const a of atts || []) {
      if (!byMsg.has(a.message_id)) byMsg.set(a.message_id, []);
      byMsg.get(a.message_id).push(a);
    }
    return messages.map((m) => ({ ...m, attachments: byMsg.get(m.id) || [] }));
  }

  static async addMessage(data, executor = pool) {
    const sendStatus = data.sendStatus || (data.scheduledSendAt ? 'scheduled' : 'sent');
    const [result] = await executor.execute(
      `INSERT INTO communication_messages
       (conversation_id, channel, direction, author_user_id, from_json, to_json, cc_json, bcc_json,
        subject, body_text, body_html, internet_message_id, in_reply_to, references_header,
        is_internal_note, send_status, scheduled_send_at, undo_expires_at, support_ticket_message_id, sent_at,
        is_auto_reply, auto_reply_kind)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        data.conversationId,
        data.channel || 'email',
        data.direction || 'inbound',
        data.authorUserId ?? null,
        data.from ? JSON.stringify(data.from) : null,
        data.to ? JSON.stringify(data.to) : null,
        data.cc ? JSON.stringify(data.cc) : null,
        data.bcc ? JSON.stringify(data.bcc) : null,
        data.subject ?? null,
        data.bodyText ?? null,
        data.bodyHtml ?? null,
        data.internetMessageId ?? null,
        data.inReplyTo ?? null,
        data.referencesHeader ?? null,
        data.isInternalNote ? 1 : 0,
        sendStatus,
        data.scheduledSendAt ?? null,
        data.undoExpiresAt ?? null,
        data.supportTicketMessageId ?? null,
        data.sentAt ?? (sendStatus === 'sent' ? new Date() : null),
        data.isAutoReply ? 1 : 0,
        data.autoReplyKind || null
      ]
    );
    const preview = String(data.bodyText || data.bodyHtml || '')
      .replace(/<[^>]+>/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 240);
    if (!['cancelled', 'preparing'].includes(sendStatus)) {
      await executor.execute(
        `UPDATE communication_conversations
         SET last_message_at = COALESCE(?, last_message_at, NOW()),
             last_message_preview = COALESCE(?, last_message_preview)
             ${data.direction === 'outbound' || data.isInternalNote ? ', draft_body = NULL, draft_updated_at = NULL' : ''}
         WHERE id = ?`,
        [
          sendStatus === 'scheduled' ? data.scheduledSendAt || new Date() : data.sentAt || new Date(),
          preview || null,
          data.conversationId
        ]
      );
    }
    if ((data.channel || 'email') === 'email' && !data.isInternalNote && !['cancelled','preparing'].includes(sendStatus)) {
      try { const {autoFileEmailMessage}=await import('../services/clientConversationRecord.service.js'); await autoFileEmailMessage(result.insertId); const {syncEmailParentContact}=await import('../services/parentContact.service.js'); await syncEmailParentContact(result.insertId); }
      catch(e) { console.warn('[client email filing]', result.insertId, e.code || 'filing_failed'); }
    }
    return result.insertId;
  }

  static async findMessageById(messageId) {
    const [rows] = await pool.execute(
      `SELECT * FROM communication_messages WHERE id = ? LIMIT 1`,
      [messageId]
    );
    const [message] = await hydrateTicketMessageBodies(rows[0] ? [mapMessage(rows[0])] : []);
    return message?.send_status === 'cancelled' ? null : message || null;
  }

  static async updateMessage(messageId, updates = {}) {
    const map = {
      sendStatus: 'send_status',
      scheduledSendAt: 'scheduled_send_at',
      undoExpiresAt: 'undo_expires_at',
      internetMessageId: 'internet_message_id',
      sentAt: 'sent_at',
      bodyText: 'body_text',
      bodyHtml: 'body_html'
    };
    const fields = [];
    const values = [];
    for (const [k, col] of Object.entries(map)) {
      if (updates[k] !== undefined) {
        fields.push(`${col} = ?`);
        values.push(updates[k]);
      }
    }
    if (!fields.length) return this.findMessageById(messageId);
    values.push(messageId);
    await pool.execute(`UPDATE communication_messages SET ${fields.join(', ')} WHERE id = ?`, values);
    if (['scheduled', 'sent'].includes(updates.sendStatus)) {
      await pool.execute(`UPDATE communication_conversations c JOIN communication_messages m ON m.conversation_id = c.id
        SET c.draft_body = NULL, c.draft_updated_at = NULL,
            c.last_message_at = COALESCE(m.sent_at, m.scheduled_send_at, m.created_at),
            c.last_message_preview = LEFT(COALESCE(m.body_text, m.subject, ''), 240)
        WHERE m.id = ? AND m.direction = 'outbound'`, [messageId]);
    }
    if (['scheduled','sent'].includes(updates.sendStatus)) {
      try { const {autoFileEmailMessage}=await import('../services/clientConversationRecord.service.js'); await autoFileEmailMessage(messageId); const {syncEmailParentContact}=await import('../services/parentContact.service.js'); await syncEmailParentContact(messageId); }
      catch(e) { console.warn('[client email filing]', messageId, e.code || 'filing_failed'); }
    }
    return this.findMessageById(messageId);
  }

  static async listDueScheduledMessages({ limit = 50 } = {}) {
    const lim = Math.min(Math.max(Number(limit) || 50, 1), 200);
    // A worker may have delivered before crashing. Never automatically resend an uncertain delivery.
    await pool
      .execute(
        `UPDATE communication_messages
         SET send_status = 'failed', send_claimed_at = NULL
         WHERE send_status = 'sending'
           AND send_claimed_at IS NOT NULL
           AND send_claimed_at < (NOW() - INTERVAL 15 MINUTE)`
      )
      .catch(() => null);
    const [rows] = await pool.execute(
      `SELECT m.*, c.agency_id, c.inbox_id, c.subject AS conversation_subject, c.external_thread_id, dc.delivery_choice AS recipient_delivery_choice
       FROM communication_messages m
       JOIN communication_conversations c ON c.id = m.conversation_id
       LEFT JOIN communication_message_delivery_choices dc ON dc.message_id=m.id AND dc.actor_user_id=m.author_user_id
       WHERE m.send_status = 'scheduled'
         AND m.scheduled_send_at IS NOT NULL
         AND m.scheduled_send_at <= NOW()
       ORDER BY m.scheduled_send_at ASC
       LIMIT ${lim}`
    );
    return rows || [];
  }

  /** Atomically claim a scheduled message so only one worker delivers it. */
  static async claimScheduledMessage(messageId) {
    const [result] = await pool.execute(
      `UPDATE communication_messages
       SET send_status = 'sending', send_claimed_at = NOW()
       WHERE id = ? AND send_status = 'scheduled' AND scheduled_send_at <= NOW()`,
      [messageId]
    );
    return Number(result?.affectedRows || 0) === 1;
  }

  static async addAttachment(messageId, att) {
    const [result] = await pool.execute(
      `INSERT INTO communication_attachments
       (message_id, filename, content_type, size_bytes, storage_key, storage_url)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [
        messageId,
        att.filename,
        att.contentType ?? null,
        att.sizeBytes ?? null,
        att.storageKey ?? null,
        att.storageUrl ?? null
      ]
    );
    return result.insertId;
  }
}

export default CommunicationConversation;
