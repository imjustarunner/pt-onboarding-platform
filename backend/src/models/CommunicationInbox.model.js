import { communicationReadQuery } from '../services/communicationReadQuery.js';
import pool from '../config/database.js';
import { privateMailboxProjectionSql, mailboxAccessCteSql, resolvedMailboxVisibilitySql, individualMailboxSql } from '../services/privateMailboxPolicy.js';

// Share only in-flight provisioning. Failures are evicted, and the next request
// reads fresh sender configuration rather than keeping an authorization cache.
const pendingSenderSyncs = new Map();

class CommunicationInbox {
  static async findById(id) {
    const [rows] = await pool.execute(
      `SELECT i.*, ${privateMailboxProjectionSql('i')}, esi.signature_image_url, esi.signature_image_path, esi.reply_to, esi.display_name AS identity_display_name
       FROM communication_inboxes i
       LEFT JOIN email_sender_identities esi ON esi.id = i.sender_identity_id
       WHERE i.id = ?
       LIMIT 1`,
      [id]
    );
    return rows[0] || null;
  }

  static async listForAgency({ agencyId, userId = null, includeInactive = false, includeActivity = false } = {}) {
    const params = [];
    let where = '1=1';
    if (agencyId != null) {
      where += ' AND (i.agency_id = ? OR i.agency_id IS NULL)';
      params.push(agencyId);
    }
    if (!includeInactive) {
      where += ' AND i.is_active = 1';
    }
    // Personal inboxes: only owner / members. Shared: all (controller role-gates).
    if (userId) {
      where += ` AND ${resolvedMailboxVisibilitySql(userId, 'i')}`;
      where += ` AND (
        i.kind = 'shared'
        OR i.owner_user_id = ?
        OR EXISTS (
          SELECT 1 FROM communication_inbox_members m
          WHERE m.inbox_id = i.id AND m.user_id = ?
        )
      )`;
      params.push(userId, userId);
    } else {
      where += ` AND i.kind = 'shared'`;
    }
    const [rows] = await communicationReadQuery(pool,
      `WITH ${mailboxAccessCteSql({ agencyId })}
       SELECT /*+ MAX_EXECUTION_TIME(12000) */ i.*,
              CASE WHEN i.individual_mailbox THEN 'personal' ELSE i.kind END AS kind,
              COALESCE(i.owner_user_id,i.inferred_owner_user_id) AS owner_user_id,
              ${includeActivity ? `EXISTS (SELECT 1 FROM communication_conversations activity WHERE activity.inbox_id=i.id
                AND activity.archived_at IS NULL AND COALESCE(activity.is_spam,0)=0) AS has_communications,` : ''}
              esi.signature_image_url,
              esi.reply_to,
              (SELECT COUNT(*) FROM communication_inbox_members m WHERE m.inbox_id = i.id) AS member_count
       FROM mailbox_access i
       LEFT JOIN email_sender_identities esi ON esi.id = i.sender_identity_id
       WHERE ${where}
       ORDER BY FIELD(i.kind, 'personal', 'shared'), i.display_name ASC`,
      params
    );
    return rows;
  }

  static async listSharedForGroupScope({ agencyId = null } = {}) {
    const params = [];
    let where = "i.is_active = 1 AND i.kind = 'shared' AND i.owner_user_id IS NULL";
    if (agencyId != null) {
      where += ' AND (i.agency_id = ? OR i.agency_id IS NULL)';
      params.push(agencyId);
    }
    const [rows] = await pool.execute(
      `SELECT i.id, i.agency_id, i.kind, i.identity_key, i.display_name, i.from_email, i.owner_user_id
       FROM communication_inboxes i
       WHERE ${where}
         AND NOT (${individualMailboxSql('i')})
       ORDER BY i.display_name ASC`,
      params
    );
    return rows || [];
  }

  static async listSharedForGroupScopeBatch({ agencyIds = [] } = {}) {
    const ids = [...new Set((agencyIds || []).map(Number).filter(n => Number.isSafeInteger(n) && n > 0))];
    if (!ids.length) return [];
    const [rows] = await pool.execute(
      `SELECT i.id, i.agency_id, i.kind, i.identity_key, i.display_name, i.from_email, i.owner_user_id
       FROM communication_inboxes i
       WHERE i.is_active = 1 AND i.kind = 'shared' AND i.owner_user_id IS NULL
         AND (i.agency_id IN (${ids.map(() => '?').join(',')}) OR i.agency_id IS NULL)
         AND NOT (${individualMailboxSql('i')})
       ORDER BY i.display_name ASC`,
      ids
    );
    return rows || [];
  }

  static async findPersonalForUser(agencyId, userId) {
    const [rows] = await pool.execute(
      `SELECT i.*, esi.signature_image_url, esi.reply_to
       FROM communication_inboxes i
       LEFT JOIN email_sender_identities esi ON esi.id = i.sender_identity_id
       WHERE i.agency_id = ? AND i.kind = 'personal' AND i.owner_user_id = ? AND i.is_active = 1
       LIMIT 1`,
      [agencyId, userId]
    );
    return rows[0] || null;
  }

  static async ensureFromSenderIdentities(agencyId) {
    if (!agencyId) return;
    const key = Number(agencyId);
    if (!Number.isSafeInteger(key) || key < 1) throw new Error('Invalid inbox agency');
    if (pendingSenderSyncs.has(key)) return pendingSenderSyncs.get(key);
    const pending = (async () => {
      // A normal consistent read holds no shared next-key locks on sender rows.
      // INSERT ... SELECT can acquire shared source locks while concurrent inbox
      // readers upsert the same destination rows. Production deadlock stacks
      // point to that statement; the original lock graph was not retained.
      const [identities] = await pool.execute(`SELECT esi.agency_id,esi.id,esi.identity_key,
          COALESCE(NULLIF(TRIM(esi.display_name),''),esi.identity_key,esi.from_email) AS display_name,esi.from_email
        FROM email_sender_identities esi
        LEFT JOIN communication_inboxes i ON i.agency_id=esi.agency_id AND i.identity_key=esi.identity_key
        WHERE esi.is_active=1 AND esi.agency_id=?
          AND COALESCE(esi.identity_key,'') NOT REGEXP '^personal_[0-9]+$'
          AND (i.id IS NULL OR NOT (i.sender_identity_id<=>esi.id)
            OR NOT (i.display_name<=>COALESCE(NULLIF(TRIM(esi.display_name),''),esi.identity_key,esi.from_email))
            OR NOT (i.from_email<=>esi.from_email) OR i.is_active<>1)
        ORDER BY esi.identity_key,esi.id`, [key]);
      for (const identity of identities) {
        for (let attempt = 0; ; attempt++) {
          try {
            await pool.execute(`INSERT INTO communication_inboxes
                (agency_id,sender_identity_id,kind,identity_key,display_name,from_email,is_active)
              VALUES (?,?,'shared',?,?,?,1)
              ON DUPLICATE KEY UPDATE sender_identity_id=VALUES(sender_identity_id),
                display_name=VALUES(display_name),from_email=VALUES(from_email),is_active=1`,
            [identity.agency_id,identity.id,identity.identity_key,identity.display_name,identity.from_email]);
            break;
          } catch (error) {
            // InnoDB rolled back this autocommit statement. Retry only a deadlock,
            // at most twice; a persistent failure still reaches the caller.
            if (error.code !== 'ER_LOCK_DEADLOCK' || attempt >= 2) throw error;
          }
        }
      }
    })();
    pendingSenderSyncs.set(key,pending);
    try { await pending; }
    finally { if (pendingSenderSyncs.get(key) === pending) pendingSenderSyncs.delete(key); }
  }

  static async findBySenderIdentityId(senderIdentityId) {
    const [rows] = await pool.execute(
      `SELECT i.*, ${privateMailboxProjectionSql('i')} FROM communication_inboxes i WHERE sender_identity_id = ? LIMIT 1`,
      [senderIdentityId]
    );
    return rows[0] || null;
  }

  static async findByFromEmail(email, agencyId = null) {
    const addr = String(email || '').trim().toLowerCase();
    if (!addr) return null;
    const params = [addr];
    let sql = `SELECT i.*, ${privateMailboxProjectionSql('i')} FROM communication_inboxes i WHERE LOWER(from_email) = ? AND is_active = 1`;
    if (agencyId != null) {
      sql += ' AND agency_id = ?';
      params.push(agencyId);
    }
    sql += ' LIMIT 1';
    const [rows] = await pool.execute(sql, params);
    return rows[0] || null;
  }

  static async userHasAccess(inboxId, userId) {
    const inbox = await this.findById(inboxId);
    if (!inbox) return false;
    if (inbox.kind === 'personal' || inbox.owner_user_id != null) return Number(inbox.owner_user_id) === Number(userId);
    if (inbox.kind === 'shared') return true; // Phase 1: backoffice roles gate at controller
    const [rows] = await pool.execute(
      `SELECT 1 FROM communication_inbox_members WHERE inbox_id = ? AND user_id = ? LIMIT 1`,
      [inboxId, userId]
    );
    return !!rows[0];
  }
}

export default CommunicationInbox;
