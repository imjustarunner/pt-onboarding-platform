import { chartOcrMode, requestOcrMode } from '../services/chartDocumentOcr.service.js';
import pool from '../config/database.js';

class ClientReferralOcr {
  static async create({ clientId = null, referralDraftId = null, phiDocumentId, requestedByUserId = null, status = 'queued', expiresAt = null }) {
    const [result] = await pool.execute(
      `INSERT INTO client_referral_ocr_requests
       (client_id, referral_draft_id, phi_document_id, requested_by_user_id, status, expires_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [clientId, referralDraftId, phiDocumentId, requestedByUserId, status, expiresAt]
    );
    return this.findById(result.insertId);
  }

  // Serialize only the create/reuse decision for one document. OCR runs outside the transaction.
  static async queueChartDocument({ clientId, agencyId, phiDocumentId, requestedByUserId, expiresAt }) {
    const db = await pool.getConnection();
    try {
      await db.beginTransaction();
      const [docs] = await db.execute("SELECT id FROM client_phi_documents WHERE id=? AND client_id=? AND agency_id=? AND removed_at IS NULL AND scan_status='clean' FOR UPDATE", [phiDocumentId,clientId,agencyId]);
      if (!docs.length) throw Object.assign(new Error('The document is no longer available for extraction.'), {status:409});
      const [rows] = await db.execute(`SELECT *, expires_at > UTC_TIMESTAMP() AS still_current FROM client_referral_ocr_requests
        WHERE client_id=? AND phi_document_id=? AND referral_draft_id IS NULL
          AND JSON_UNQUOTE(JSON_EXTRACT(IF(JSON_VALID(encryption_aad),encryption_aad,NULL),'$.mode'))=?
        ORDER BY id DESC LIMIT 1`, [clientId,phiDocumentId,chartOcrMode]);
      const existing = rows[0];
      let id = existing?.id;
      const reusable = existing?.still_current && requestOcrMode(existing) === chartOcrMode
        && (['queued','processing'].includes(existing.status) || (existing.status === 'completed' && existing.result_text_encrypted));
      if (!reusable) {
        const [created] = await db.execute(`INSERT INTO client_referral_ocr_requests
          (client_id,phi_document_id,requested_by_user_id,status,expires_at,encryption_aad) VALUES (?,?,?,'queued',?,?)`,
          [clientId,phiDocumentId,requestedByUserId,expiresAt,JSON.stringify({mode:chartOcrMode})]);
        id = created.insertId;
      }
      const [saved] = await db.execute('SELECT * FROM client_referral_ocr_requests WHERE id=?', [id]);
      await db.commit();
      return {request:saved[0], reused:id === existing?.id};
    } catch (error) {
      await db.rollback();
      throw error;
    } finally { db.release(); }
  }

  static async findById(id) {
    const [rows] = await pool.execute(
      `SELECT * FROM client_referral_ocr_requests WHERE id = ? LIMIT 1`,
      [id]
    );
    return rows[0] || null;
  }

  static async findByClientId(clientId) {
    const [rows] = await pool.execute(
      `SELECT * FROM client_referral_ocr_requests
       WHERE client_id = ?
       ORDER BY created_at DESC, id DESC`,
      [clientId]
    );
    return rows;
  }

  static async findByDraftId(referralDraftId) {
    const [rows] = await pool.execute(
      `SELECT * FROM client_referral_ocr_requests
       WHERE referral_draft_id = ?
       ORDER BY created_at DESC, id DESC`,
      [referralDraftId]
    );
    return rows;
  }

  static async updateById(id, updates, { expectedStatus } = {}) {
    if (!id || !updates) return this.findById(id);
    const fields = [];
    const values = [];
    for (const [key, val] of Object.entries(updates)) {
      fields.push(`${key} = ?`);
      values.push(val);
    }
    if (!fields.length) return this.findById(id);
    values.push(id);
    if (expectedStatus) values.push(expectedStatus);
    const [result] = await pool.execute(`UPDATE client_referral_ocr_requests SET ${fields.join(', ')} WHERE id = ?${expectedStatus ? ' AND status = ? AND (expires_at IS NULL OR expires_at > UTC_TIMESTAMP())' : ''}`, values);
    if (expectedStatus && !result.affectedRows) return null;
    return this.findById(id);
  }
}

export default ClientReferralOcr;
