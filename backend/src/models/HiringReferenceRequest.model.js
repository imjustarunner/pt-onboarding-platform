import crypto from 'crypto';
import { legacyReferenceQuestionnaire } from '../utils/hiringReferenceQuestionnaire.js';
import pool from '../config/database.js';
import { queueReferenceReceipt } from '../services/hiringReferenceReceiptQueue.js';

function parseJsonMaybe(v) {
  if (v == null) return null;
  if (typeof v === 'object') return v;
  if (typeof v === 'string') {
    try {
      return JSON.parse(v);
    } catch {
      return null;
    }
  }
  return null;
}

class HiringReferenceRequest {
  static mapRow(row) {
    if (!row) return null;
    const stored = parseJsonMaybe(row.responses_json);
    return {
      ...row,
      responses_json: row.status === 'completed' ? stored : null,
      questionnaire: stored?.questionnaireSnapshot || legacyReferenceQuestionnaire,
      referenceContact: stored?.referenceContactSnapshot || null,
      declined: stored?.declined === true
    };
  }

  static newOpenTrackToken() {
    return crypto.randomBytes(16).toString('hex');
  }

  static async insertRow({
    hiringProfileId,
    agencyId,
    candidateUserId,
    referenceIndex,
    referenceName,
    referenceEmail,
    publicLinkToken,
    openTrackToken = null,
    tokenExpiresAt,
    status = 'sent',
    sentByUserId = null,
    intakeSubmissionId = null,
    questionnaire = null,
    referenceContact = null
  }) {
    const openTok = String(openTrackToken || '').trim() || this.newOpenTrackToken();
    const [result] = await pool.execute(
      `INSERT INTO hiring_reference_requests (
        hiring_profile_id, agency_id, candidate_user_id, reference_index,
        reference_name, reference_email, public_link_token, open_track_token, token_expires_at, status,
        sent_at, sent_by_user_id, intake_submission_id, responses_json
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP, ?, ?, ?)`,
      [
        hiringProfileId,
        agencyId,
        candidateUserId,
        referenceIndex,
        referenceName,
        referenceEmail,
        publicLinkToken,
        openTok,
        tokenExpiresAt,
        status,
        sentByUserId || null,
        intakeSubmissionId || null,
        questionnaire || referenceContact ? JSON.stringify({ questionnaireSnapshot: questionnaire, referenceContactSnapshot: referenceContact }) : null
      ]
    );
    const [rows] = await pool.execute('SELECT * FROM hiring_reference_requests WHERE id = ?', [result.insertId]);
    return this.mapRow(rows[0]);
  }

  static async markSent(id) {
    await pool.execute("UPDATE hiring_reference_requests SET status='sent', sent_at=CURRENT_TIMESTAMP WHERE id=? AND status='send_failed'", [id]);
  }

  static async findByPublicLinkToken(token) {
    const t = String(token || '').trim().toLowerCase();
    if (!t) return null;
    const [rows] = await pool.execute('SELECT * FROM hiring_reference_requests WHERE public_link_token = ? LIMIT 1', [t]);
    return this.mapRow(rows[0] || null);
  }

  static async findByOpenTrackToken(token) {
    const t = String(token || '').trim().toLowerCase();
    if (!t) return null;
    const [rows] = await pool.execute('SELECT * FROM hiring_reference_requests WHERE open_track_token = ? LIMIT 1', [t]);
    return this.mapRow(rows[0] || null);
  }

  static async listByProfileAndAgency(hiringProfileId, agencyId) {
    const [rows] = await pool.execute(
      `SELECT * FROM hiring_reference_requests
       WHERE hiring_profile_id = ? AND agency_id = ?
       ORDER BY reference_index ASC, id ASC`,
      [hiringProfileId, agencyId]
    );
    return (rows || []).map((r) => this.mapRow(r));
  }

  // Readiness needs evidence of delivery/completion, never answers or bearer links.
  static async listReadinessByProfileAndAgency(hiringProfileId, agencyId, candidateUserId) {
    const [rows] = await pool.execute(`SELECT candidate_user_id,reference_index,reference_email,status,
      (JSON_UNQUOTE(JSON_EXTRACT(responses_json,'$.declined'))='true') AS declined
      FROM hiring_reference_requests WHERE hiring_profile_id=? AND agency_id=? AND candidate_user_id=?`,
    [hiringProfileId, agencyId, candidateUserId]);
    return rows.map(row => ({ ...row, declined: Number(row.declined) === 1 }));
  }

  static async hasActiveSentForIndex(hiringProfileId, referenceIndex) {
    const [rows] = await pool.execute(
      `SELECT id FROM hiring_reference_requests
       WHERE hiring_profile_id = ?
         AND reference_index = ?
         AND (
           status = 'completed'
           OR (status = 'sent' AND token_expires_at > NOW())
         )
       LIMIT 1`,
      [hiringProfileId, referenceIndex]
    );
    return (rows || []).length > 0;
  }

  static async markDeclined(id) {
    const db = await pool.getConnection();
    try {
      await db.beginTransaction();
      const [result] = await db.execute(`UPDATE hiring_reference_requests
        SET status = 'cancelled', responses_json = JSON_SET(COALESCE(responses_json, JSON_OBJECT()), '$.declined', CAST('true' AS JSON)), updated_at = CURRENT_TIMESTAMP
        WHERE id = ? AND status = 'sent' AND token_expires_at > NOW()`, [id]);
      if (result.affectedRows !== 1) { await db.rollback(); return false; }
      const [[row]] = await db.execute('SELECT * FROM hiring_reference_requests WHERE id = ?', [id]);
      await queueReferenceReceipt(db, { agencyId: row.agency_id, candidateUserId: row.candidate_user_id,
        sourceKind: 'online', sourceId: row.id, referenceIndex: row.reference_index });
      await db.commit();
      return true;
    } catch (error) { await db.rollback(); throw error; }
    finally { db.release(); }
  }

  static async markCompleted(id, responsesJson) {
    const db = await pool.getConnection();
    try {
      await db.beginTransaction();
      const [result] = await db.execute(
        `UPDATE hiring_reference_requests SET status = 'completed', completed_at = CURRENT_TIMESTAMP,
         responses_json = ?, updated_at = CURRENT_TIMESTAMP
         WHERE id = ? AND status = 'sent' AND token_expires_at > NOW() LIMIT 1`,
        [JSON.stringify(responsesJson || {}), id]
      );
      if (!result.affectedRows) { await db.rollback(); return null; }
      const [rows] = await db.execute('SELECT * FROM hiring_reference_requests WHERE id = ?', [id]);
      const row = rows[0];
      await db.execute(`UPDATE hiring_reference_requests SET status = 'cancelled', updated_at = CURRENT_TIMESTAMP
        WHERE hiring_profile_id = ? AND agency_id = ? AND reference_index = ? AND status = 'sent' AND id <> ?`,
        [row.hiring_profile_id, row.agency_id, row.reference_index, id]);
      await queueReferenceReceipt(db, { agencyId: row.agency_id, candidateUserId: row.candidate_user_id,
        sourceKind: 'online', sourceId: row.id, referenceIndex: row.reference_index });
      await db.commit();
      return this.mapRow(row);
    } catch (error) { await db.rollback(); throw error; }
    finally { db.release(); }
  }

  static async recordLinkOpen(id) {
    const [result] = await pool.execute(`UPDATE hiring_reference_requests SET link_opened_at = CURRENT_TIMESTAMP WHERE id = ? AND link_opened_at IS NULL AND status = 'sent'`, [id]);
    return Number(result.affectedRows) > 0;
  }

  static async markReminder48h(id) {
    await pool.execute('UPDATE hiring_reference_requests SET reminder_48h_sent_at = CURRENT_TIMESTAMP WHERE id = ?', [id]);
  }

  static async markReminder3d(id) {
    await pool.execute(
      `UPDATE hiring_reference_requests SET reminder_3d_sent_at = CURRENT_TIMESTAMP WHERE id = ? AND reminder_3d_sent_at IS NULL`,
      [id]
    );
  }

  static async markReminder24h(id) {
    await pool.execute(
      `UPDATE hiring_reference_requests SET reminder_24h_sent_at = CURRENT_TIMESTAMP WHERE id = ? AND reminder_24h_sent_at IS NULL`,
      [id]
    );
  }

  static async expireStaleRows() {
    await pool.execute(
      `UPDATE hiring_reference_requests
       SET status = 'expired', updated_at = CURRENT_TIMESTAMP
       WHERE status = 'sent' AND token_expires_at < NOW()`
    );
  }

  static async listPendingForReminders() {
    const [rows] = await pool.execute(
      `SELECT * FROM hiring_reference_requests
       WHERE status = 'sent'
         AND token_expires_at > NOW()
         AND (reminder_48h_sent_at IS NULL OR reminder_24h_sent_at IS NULL)`
    );
    return (rows || []).map((r) => this.mapRow(r));
  }

  /**
   * Sets email_opened_at the first time a valid open-track token is hit.
   * @returns {{ row: object|null, firstOpen: boolean }}
   */
  static async recordFirstEmailOpenByToken(rawToken) {
    const t = String(rawToken || '').trim().toLowerCase();
    if (!t) return { row: null, firstOpen: false };
    const [res] = await pool.execute(
      `UPDATE hiring_reference_requests
       SET email_opened_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP
       WHERE open_track_token = ? AND email_opened_at IS NULL`,
      [t]
    );
    const firstOpen = Number(res?.affectedRows || 0) > 0;
    const [rows] = await pool.execute('SELECT * FROM hiring_reference_requests WHERE open_track_token = ? LIMIT 1', [t]);
    const row = this.mapRow(rows[0] || null);
    return { row, firstOpen };
  }
}

export default HiringReferenceRequest;
