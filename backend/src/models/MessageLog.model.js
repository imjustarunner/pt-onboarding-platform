import { assignedSmsAccessSql } from '../utils/assignedSmsAccessSql.js';
import { smsThreadKey } from '../utils/smsThreadIdentity.js';
import pool from '../config/database.js';

class MessageLog {
  static async syncParentContact(id) {
    try { const {syncSmsParentContact}=await import('../services/parentContact.service.js'); await syncSmsParentContact(id); }
    catch(e) { console.warn('[parent contact SMS]', id, e.code || 'sync_failed'); }
  }
  static normalizePhone(phone) {
    if (!phone) return null;
    const str = String(phone).trim();
    if (str.startsWith('+')) return '+' + str.slice(1).replace(/[^\d]/g, '');
    const digits = str.replace(/[^\d]/g, '');
    if (digits.length === 10) return `+1${digits}`;
    if (digits.length === 11 && digits.startsWith('1')) return `+${digits}`;
    return digits ? `+${digits}` : null;
  }

  static async createInbound({
    agencyId = null,
    userId,
    assignedUserId = null,
    numberId = null,
    ownerType = null,
    clientId = null,
    agencyContactId = null,
    body,
    fromNumber,
    toNumber,
    providerMessageSid = null,
    metadata = null
  }) {
    const [result] = await pool.execute(
      `INSERT INTO message_logs
       (agency_id, number_id, user_id, assigned_user_id, owner_type, client_id, agency_contact_id, direction, body, from_number, to_number, twilio_message_sid, delivery_status, metadata, sms_thread_key)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'INBOUND', ?, ?, ?, ?, 'received', ?, ?)`,
      [
        agencyId,
        numberId,
        userId,
        assignedUserId,
        ownerType,
        clientId,
        agencyContactId,
        body,
        this.normalizePhone(fromNumber) || fromNumber,
        this.normalizePhone(toNumber) || toNumber,
        providerMessageSid,
        metadata ? JSON.stringify(metadata) : null,
        smsThreadKey({ clientId, contactId: agencyContactId, fromNumber, toNumber, direction: 'INBOUND' })
      ]
    );
    await this.syncParentContact(result.insertId);
    return this.findById(result.insertId);
  }

  static async createOutbound({
    agencyId = null,
    userId,
    assignedUserId = null,
    numberId = null,
    ownerType = null,
    clientId = null,
    agencyContactId = null,
    body,
    fromNumber,
    toNumber,
    providerMessageSid = null,
    deliveryStatus = 'pending',
    metadata = null
  }) {
    const [result] = await pool.execute(
      `INSERT INTO message_logs
       (agency_id, number_id, user_id, assigned_user_id, owner_type, client_id, agency_contact_id, direction, body, from_number, to_number, twilio_message_sid, delivery_status, metadata, sms_thread_key)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'OUTBOUND', ?, ?, ?, ?, ?, ?, ?)`,
      [
        agencyId,
        numberId,
        userId,
        assignedUserId,
        ownerType,
        clientId,
        agencyContactId,
        body,
        this.normalizePhone(fromNumber) || fromNumber,
        this.normalizePhone(toNumber) || toNumber,
        providerMessageSid,
        deliveryStatus,
        metadata ? JSON.stringify(metadata) : null,
        smsThreadKey({ clientId, contactId: agencyContactId, fromNumber, toNumber, direction: 'OUTBOUND' })
      ]
    );
    await this.syncParentContact(result.insertId);
    return this.findById(result.insertId);
  }

  static async markSent(id, sid = null, metadata = null) {
    await pool.execute(
      `UPDATE message_logs
       SET delivery_status = CASE WHEN (twilio_message_sid LIKE BINARY 'notifyre:%'
             OR (twilio_message_sid IS NULL AND ? LIKE BINARY 'notifyre:%'
                 AND BINARY JSON_UNQUOTE(JSON_EXTRACT(metadata, '$.sid')) = ?))
             AND delivery_status IN ('delivered','failed','undeliverable','undelivered','rejected','expired')
             THEN delivery_status ELSE 'sent' END,
           twilio_message_sid = COALESCE(twilio_message_sid, ?),
           metadata = COALESCE(?, metadata)
       WHERE id = ?`,
      [sid, sid, sid, metadata ? JSON.stringify(metadata) : null, id]
    );
    await this.syncParentContact(id);
    return this.findById(id);
  }

  /**
   * Persist the outcome for the exact clinical attempt created before dispatch.
   * Safe to repeat the same write after an ambiguous DB response. Preserve
   * unrelated metadata and later delivery callbacks. A partial receipt ID is
   * evidence only, never the canonical ID for a whole accepted text.
   */
  static async recordClinicalSmsOutcome(id, { agencyId, userId, outcome, provider = null,
    sid = null, providerStatus = null, reason = null } = {}) {
    if (!Number.isSafeInteger(Number(id)) || Number(id) <= 0 ||
        !['accepted','not_submitted','rejected','uncertain'].includes(outcome) ||
        (outcome === 'accepted' && !sid)) throw new Error('Invalid clinical SMS outcome');
    const canonicalSid = outcome === 'accepted' ? sid : null;
    const status = outcome === 'accepted' ? 'sent' : outcome === 'uncertain' ? 'unknown' : 'failed';
    const params = [status, canonicalSid, outcome, provider, providerStatus, sid, reason,
      provider, outcome === 'accepted' ? providerStatus : null, id, agencyId ?? null, userId, canonicalSid, canonicalSid];
    await pool.execute(`UPDATE message_logs
       SET delivery_status = CASE WHEN delivery_status IN ('pending','unknown') THEN ? ELSE delivery_status END,
           twilio_message_sid = COALESCE(twilio_message_sid, ?),
           metadata = JSON_SET(metadata,
             '$.clinicalSmsAttempt.outcome', ?, '$.clinicalSmsAttempt.provider', ?,
             '$.clinicalSmsAttempt.providerStatus', ?, '$.clinicalSmsAttempt.providerReceiptId', ?,
             '$.clinicalSmsAttempt.reason', ?, '$.provider', COALESCE(?, JSON_UNQUOTE(JSON_EXTRACT(metadata, '$.provider'))),
             '$.status', COALESCE(?, JSON_UNQUOTE(JSON_EXTRACT(metadata, '$.status'))))
       WHERE id = ? AND agency_id <=> ? AND user_id = ? AND direction = 'OUTBOUND'
         AND JSON_UNQUOTE(JSON_EXTRACT(metadata, '$.clinicalSmsAttempt.version')) = '1'
         AND JSON_UNQUOTE(JSON_EXTRACT(metadata, '$.clinicalSmsAttempt.outcome')) = 'awaiting_provider'
         AND (? IS NULL OR twilio_message_sid IS NULL OR HEX(twilio_message_sid) = HEX(?))`, params);
    const [[row]] = await pool.execute(`SELECT * FROM message_logs
      WHERE id = ? AND agency_id <=> ? AND user_id = ? AND direction = 'OUTBOUND' LIMIT 1`, [id, agencyId ?? null, userId]);
    let meta = row?.metadata;
    if (typeof meta === 'string') meta = JSON.parse(meta);
    const saved = meta?.clinicalSmsAttempt;
    if (saved?.version !== 1 || saved?.outcome !== outcome ||
        (saved.providerReceiptId ?? null) !== (sid ?? null) ||
        (saved.provider ?? null) !== (provider ?? null) ||
        (saved.providerStatus ?? null) !== (providerStatus ?? null) ||
        (saved.reason ?? null) !== (reason ?? null) ||
        (canonicalSid && row.twilio_message_sid !== canonicalSid)) {
      throw new Error('Clinical SMS outcome could not be verified');
    }
    if (outcome === 'accepted') await this.syncParentContact(id);
    return row;
  }

  static async markFailed(id, errorMessage) {
    const metadata = { error: errorMessage };
    await pool.execute(
      `UPDATE message_logs
       SET delivery_status = 'failed',
           metadata = COALESCE(?, metadata)
       WHERE id = ?`,
      [JSON.stringify(metadata), id]
    );
    return this.findById(id);
  }

  static async findById(id) {
    const [rows] = await pool.execute('SELECT * FROM message_logs WHERE id = ?', [id]);
    return rows[0] || null;
  }

  static async listRecentForAgency(agencyId, { limit = 50 } = {}) {
    const [rows] = await pool.execute(
      `SELECT ml.*,
              c.initials AS client_initials,
              ac.full_name AS contact_name,
              u.first_name AS user_first_name,
              u.last_name AS user_last_name
       FROM message_logs ml
       LEFT JOIN clients c ON ml.client_id = c.id
       LEFT JOIN agency_contacts ac ON ml.agency_contact_id = ac.id
       LEFT JOIN users u ON ml.user_id = u.id
       WHERE ml.agency_id = ?
       ORDER BY ml.created_at DESC
       LIMIT ?`,
      [agencyId, limit]
    );
    return rows;
  }

  /**
   * @param {number} userId - Current user loading the thread
   * @param {number} [clientId] - Client for the thread
   * @param {number} [agencyContactId] - Contact for the thread
   * @param {number} limit - Max messages to return
   * @param {number[]} [assignedNumberIds] - For providers: include messages to/from these number_ids (multi-recipient pools)
   */
  static async listThread({ userId, clientId = null, agencyContactId = null, limit = 100, assignedNumberIds = [] }) {
    const ids = (assignedNumberIds || []).map(Number).filter(Boolean);
    const conditions = ['(ml.user_id = ? OR ml.number_id IN (' + (ids.length > 0 ? ids.map(() => '?').join(',') : 'NULL') + ') OR ' + assignedSmsAccessSql + ')'];
    const params = [userId, ...ids, userId, userId, userId];

    if (clientId) {
      conditions.push('client_id = ?');
      params.push(clientId);
    } else if (agencyContactId) {
      conditions.push('agency_contact_id = ?');
      params.push(agencyContactId);
    } else {
      throw new Error('Either clientId or agencyContactId is required');
    }

    const safeLimit = Number.isFinite(Number(limit)) ? Math.min(200, Math.max(1, Math.trunc(Number(limit)))) : 100;
    const [rows] = await pool.execute(
      `SELECT ml.*
       FROM message_logs ml
       WHERE ${conditions.join(' AND ')}
       ORDER BY created_at DESC
       LIMIT ${safeLimit}`,
      params
    );
    return rows;
  }
}

export default MessageLog;

