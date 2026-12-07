/**
 * Hub delayed/scheduled sends for secure, internal, and SMS (email uses communication_messages).
 */
import pool from '../config/database.js';
import { assertInternalChatAttachmentPath } from '../utils/chatAttachmentPolicy.js';
import { heldHubAttachmentExclusion } from '../utils/conversaAttachmentMaintenance.js';
import { protectQueuedMessage, openQueuedMessage } from './secureQueuePayload.service.js';

const MAX_DELAY_SECONDS = 600; // 10 minutes
export const DEFAULT_DELAY_SECONDS = 20;
export { MAX_DELAY_SECONDS };

// Old draining workers only claim `queued`. New secure payloads require the
// current recipient-aware dispatcher, so keep them outside that old protocol.
const PENDING_STATUS_SQL = "('queued', 'queued_secure')";
function openOwnerQueueItem(row) {
  const opened = openQueuedMessage(row);
  return opened?.status === 'queued_secure' ? { ...opened, status: 'queued' } : opened;
}

export function clampSendDelaySeconds(raw, fallback = DEFAULT_DELAY_SECONDS) {
  const n = Number(raw);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(MAX_DELAY_SECONDS, Math.max(1, Math.round(n)));
}

export async function enqueueHubMessage({
  agencyId,
  userId,
  personKey,
  channel,
  body = null,
  subject = null,
  payload = null,
  scheduledSendAt,
  queueReason = 'undo_delay',
  relatedConversationId = null,
  relatedMessageId = null
} = {}) {
  const when = scheduledSendAt instanceof Date ? scheduledSendAt : new Date(scheduledSendAt);
  if (!agencyId || !userId || !personKey || !channel || Number.isNaN(when.getTime())) {
    const err = new Error('Invalid queue payload');
    err.status = 400;
    throw err;
  }
  // Current text-only submissions use an explicit empty list. Keep historical
  // JSON-null rows held for owner review rather than releasing aged work.
  if (channel === 'internal' && payload?.attachments === null) {
    payload = { ...payload, attachments: [] };
  }
  if (channel === 'internal' && Array.isArray(payload?.attachments)) {
    for (const attachment of payload.attachments) {
      assertInternalChatAttachmentPath(attachment?.filePath || attachment?.file_path, payload.threadId, userId);
    }
  }
  ({ body, subject, payload } = protectQueuedMessage({ channel, body, subject, payload }));
  const [result] = await pool.execute(
    `INSERT INTO hub_message_queue
      (agency_id, user_id, person_key, channel, body, subject, payload_json,
       scheduled_send_at, queue_reason, status, related_conversation_id, related_message_id)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      agencyId,
      userId,
      String(personKey),
      String(channel),
      body,
      subject,
      payload ? JSON.stringify(payload) : null,
      when,
      queueReason,
      channel === 'secure' ? 'queued_secure' : 'queued',
      relatedConversationId,
      relatedMessageId
    ]
  );
  return findHubQueueItem(result.insertId);
}

export async function findHubQueueItem(id) {
  const [rows] = await pool.execute(`SELECT * FROM hub_message_queue WHERE id = ? LIMIT 1`, [id]);
  return openOwnerQueueItem(rows?.[0] || null);
}

export async function listHubQueuedMessages({ userId, agencyId = null, limit = 50 } = {}) {
  const lim = Math.min(Math.max(Number(limit) || 50, 1), 100);
  const params = [userId];
  let agencyClause = '';
  if (agencyId) {
    agencyClause = 'AND agency_id = ?';
    params.push(agencyId);
  }
  const [rows] = await pool.execute(
    `SELECT * FROM hub_message_queue
     WHERE user_id = ? AND status IN ${PENDING_STATUS_SQL} ${agencyClause}
     ORDER BY scheduled_send_at ASC, id ASC
     LIMIT ${lim}`,
    params
  );
  return (rows || []).map(openOwnerQueueItem);
}

export async function cancelHubQueuedMessage({ id, userId }) {
  const row = await findHubQueueItem(id);
  if (!row) {
    const err = new Error('Queued message not found');
    err.status = 404;
    throw err;
  }
  if (Number(row.user_id) !== Number(userId)) {
    const err = new Error('Access denied');
    err.status = 403;
    throw err;
  }
  if (row.status !== 'queued') {
    const err = new Error('Message is no longer queued');
    err.status = 400;
    throw err;
  }
  const [cancelled] = await pool.execute(
    `UPDATE hub_message_queue SET status = 'cancelled', updated_at = CURRENT_TIMESTAMP
     WHERE id = ? AND user_id = ? AND status IN ${PENDING_STATUS_SQL}`,
    [id, userId]
  );
  if (Number(cancelled?.affectedRows || 0) !== 1) throw Object.assign(new Error('Message is no longer queued'), { status: 409 });
  return {
    cancelled: true,
    id: Number(id),
    body: row.body || '',
    subject: row.subject || '',
    channel: row.channel,
    personKey: row.person_key,
    agencyId: row.agency_id,
    payload: row.payload_json
      ? typeof row.payload_json === 'string'
        ? JSON.parse(row.payload_json)
        : row.payload_json
      : null
  };
}

export async function listDueHubQueue({ limit = 40 } = {}) {
  const lim = Math.min(Math.max(Number(limit) || 40, 1), 100);
  // An interrupted delivery may already have reached its recipient. Require review rather than resending.
  await pool
    .execute(
      `UPDATE hub_message_queue
       SET status = 'failed', error_message = 'Delivery interrupted; verify before resending', updated_at = CURRENT_TIMESTAMP
       WHERE status = 'sending'
         AND updated_at < (NOW() - INTERVAL 15 MINUTE)`
    )
    .catch(() => null);
  const [rows] = await pool.execute(
    `SELECT * FROM hub_message_queue
     WHERE status IN ${PENDING_STATUS_SQL} AND scheduled_send_at <= NOW()
       ${heldHubAttachmentExclusion()}
     ORDER BY scheduled_send_at ASC, id ASC
     LIMIT ${lim}`
  );
  return rows || [];
}

/**
 * Atomically claim a queued row for sending. Returns true only if this caller owns the send.
 */
export async function claimHubQueueRow(id) {
  const [result] = await pool.execute(
    `UPDATE hub_message_queue
     SET status = 'sending', updated_at = CURRENT_TIMESTAMP
     WHERE id = ? AND status IN ${PENDING_STATUS_SQL} ${heldHubAttachmentExclusion()}`,
    [id]
  );
  return Number(result?.affectedRows || 0) === 1;
}

export async function countHubQueuedMessages({ userId, agencyId = null } = {}) {
  if (!userId) return 0;
  const params = [userId];
  let agencyClause = '';
  if (agencyId) {
    agencyClause = 'AND agency_id = ?';
    params.push(agencyId);
  }
  const [rows] = await pool.execute(
    `SELECT COUNT(*) AS n FROM hub_message_queue
     WHERE user_id = ? AND status IN ${PENDING_STATUS_SQL} ${agencyClause}`,
    params
  );
  return Number(rows?.[0]?.n || 0);
}

export async function listHubQueuedForPerson({
  userId,
  personKey,
  agencyId = null,
  limit = 20
} = {}) {
  if (!userId || !personKey) return [];
  const lim = Math.min(Math.max(Number(limit) || 20, 1), 50);
  const params = [userId, String(personKey)];
  let agencyClause = '';
  if (agencyId) {
    agencyClause = 'AND agency_id = ?';
    params.push(agencyId);
  }
  const [rows] = await pool.execute(
    `SELECT * FROM hub_message_queue
     WHERE user_id = ?
       AND person_key = ?
       AND status IN ${PENDING_STATUS_SQL}
       ${agencyClause}
     ORDER BY scheduled_send_at ASC, id ASC
     LIMIT ${lim}`,
    params
  );
  return (rows || []).map(openOwnerQueueItem);
}

export async function markHubQueueSent(id) {
  const [result] = await pool.execute(
    `UPDATE hub_message_queue SET status = 'sent', error_message = NULL, updated_at = CURRENT_TIMESTAMP
      WHERE id = ? AND status = 'sending'`, [id]
  );
  if (Number(result?.affectedRows || 0) === 1) return;
  const [[row]] = await pool.execute('SELECT status FROM hub_message_queue WHERE id = ? LIMIT 1', [id]);
  // A lost DB acknowledgement can mean the previous update already committed.
  if (row?.status !== 'sent') throw new Error('Queue completion requires review');
}

const REVIEW_MESSAGE = 'Delivery needs review. Check communication history or contact Support before resending.';
const INTERRUPTED_MESSAGE = 'Delivery interrupted; verify before resending';

export async function listHubDeliveryReviews({ userId, agencyIds }) {
  if (!agencyIds.length) return [];
  const [rows] = await pool.execute(
    `SELECT id, agency_id, channel, scheduled_send_at FROM hub_message_queue
       WHERE user_id = ? AND agency_id IN (${agencyIds.map(() => '?').join(',')})
         AND status = 'failed' AND error_message IN (?, ?)
       ORDER BY updated_at DESC, id DESC LIMIT 60`,
    [userId, ...agencyIds, REVIEW_MESSAGE, INTERRUPTED_MESSAGE]
  );
  return rows;
}

export async function markHubQueueFailed(id, message, { requiresReview = false } = {}) {
  await pool.execute(
    `UPDATE hub_message_queue
     SET status = 'failed', error_message = ?, updated_at = CURRENT_TIMESTAMP
     WHERE id = ? AND status = 'sending'`,
    [requiresReview ? REVIEW_MESSAGE : String(message || '').slice(0, 500), id]
  );
}
