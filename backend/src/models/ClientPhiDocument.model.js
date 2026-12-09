import pool from '../config/database.js';

class ClientPhiDocument {
  static async create(data) {
    const {
      clientId,
      agencyId,
      schoolOrganizationId,
      intakeSubmissionId = null,
      referralDraftId = null,
      storagePath,
      originalName = null,
      documentTitle = null,
      documentType = null,
      mimeType = null,
      uploadedByUserId = null,
      scanStatus = null,
      scanResult = null,
      scannedAt = null,
      quarantinePath = null,
      isEncrypted = false,
      encryptionKeyId = null,
      encryptionWrappedKey = null,
      encryptionIv = null,
      encryptionAuthTag = null,
      encryptionAlg = null,
      exportedToEhrAt = null,
      exportedToEhrByUserId = null,
      removedAt = null,
      removedByUserId = null,
      removedReason = null,
      expiresAt = null
    } = data;

    const [result] = await pool.execute(
      `INSERT INTO client_phi_documents
       (client_id, agency_id, school_organization_id, intake_submission_id, referral_draft_id, storage_path, original_name, document_title, document_type, mime_type, uploaded_by_user_id,
        scan_status, scan_result, scanned_at, quarantine_path,
        is_encrypted, encryption_key_id, encryption_wrapped_key, encryption_iv, encryption_auth_tag, encryption_alg,
        exported_to_ehr_at, exported_to_ehr_by_user_id, removed_at, removed_by_user_id, removed_reason, expires_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        clientId,
        agencyId,
        schoolOrganizationId,
        intakeSubmissionId,
        referralDraftId,
        storagePath,
        originalName,
        documentTitle,
        documentType,
        mimeType,
        uploadedByUserId,
        scanStatus,
        scanResult,
        scannedAt,
        quarantinePath,
        isEncrypted ? 1 : 0,
        encryptionKeyId,
        encryptionWrappedKey,
        encryptionIv,
        encryptionAuthTag,
        encryptionAlg,
        exportedToEhrAt,
        exportedToEhrByUserId,
        removedAt,
        removedByUserId,
        removedReason,
        expiresAt
      ]
    );
    return documentType==='private_client_medical_history' ? this.findById(result.insertId,{includePrivateHistory:true}) : this.findById(result.insertId);
  }

  static async findById(id, {includePrivateHistory=false}={}) {
    const [rows] = await pool.execute(`SELECT * FROM client_phi_documents WHERE id = ? ${includePrivateHistory?'':"AND COALESCE(document_type,'') <> 'private_client_medical_history'"} LIMIT 1`, [id]);
    return rows[0] || null;
  }

  static async findByClientId(clientId, {includePrivateHistory=false}={}) {
    const [rows] = await pool.execute(
      `SELECT * FROM client_phi_documents
       WHERE client_id = ? ${includePrivateHistory?'':"AND COALESCE(document_type,'') <> 'private_client_medical_history'"}
       ORDER BY uploaded_at DESC, id DESC`,
      [clientId]
    );
    return rows;
  }

  static async listByClientId(clientId) {
    return this.findByClientId(clientId);
  }

  static async findSchoolPaperPacketsForClient(clientId, documentId = null) {
    const [rows] = await pool.execute(
      `SELECT p.*, d.id AS source_referral_draft_id, d.submission_date AS source_submission_date, d.submitted_at AS source_submitted_at
       FROM client_phi_documents p
       LEFT JOIN referral_packet_upload_drafts d ON d.phi_document_id = p.id
         AND d.created_client_id = p.client_id AND d.agency_id = p.agency_id
         AND d.status = 'submitted'
       WHERE p.client_id = ?
         AND p.removed_at IS NULL
         AND COALESCE(p.document_type,'') <> 'school_supporting_document'
         AND (d.id IS NOT NULL OR p.document_type = 'paper_enrollment_packet')
         ${documentId ? 'AND p.id = ?' : ''}
       ORDER BY (p.document_type = 'paper_enrollment_packet') DESC, p.uploaded_at DESC, p.id DESC`,
      documentId ? [clientId, documentId] : [clientId]
    );
    return rows;
  }

  static async findSchoolPaperPacket(clientId, documentId) {
    return (await this.findSchoolPaperPacketsForClient(clientId, documentId))[0] || null;
  }

  static async listByIntakeSubmissionId(intakeSubmissionId) {
    const [rows] = await pool.execute(
      `SELECT * FROM client_phi_documents
       WHERE intake_submission_id = ?
       ORDER BY id ASC`,
      [intakeSubmissionId]
    );
    return rows;
  }

  static async findByDraftId(referralDraftId) {
    const [rows] = await pool.execute(
      `SELECT * FROM client_phi_documents
       WHERE referral_draft_id = ?
       ORDER BY uploaded_at DESC, id DESC`,
      [referralDraftId]
    );
    return rows;
  }

  static async deleteByIds(ids = []) {
    const list = Array.isArray(ids) ? ids.filter((id) => Number(id)) : [];
    if (!list.length) return 0;
    const placeholders = list.map(() => '?').join(', ');
    const [result] = await pool.execute(
      `DELETE FROM client_phi_documents WHERE id IN (${placeholders})`,
      list
    );
    return Number(result?.affectedRows || 0);
  }

  static async findByStoragePath(storagePath, {includePrivateHistory=false}={}) {
    const [rows] = await pool.execute(
      `SELECT * FROM client_phi_documents WHERE storage_path = ? ${includePrivateHistory?'':"AND COALESCE(document_type,'') <> 'private_client_medical_history'"} LIMIT 1`,
      [storagePath]
    );
    return rows[0] || null;
  }

  static async updateScanStatusById({ id, scanStatus, scanResult = null, scannedAt = null, storagePath = null }) {
    if (!id) return null;
    const updates = [];
    const values = [];
    if (scanStatus !== undefined) {
      updates.push('scan_status = ?');
      values.push(scanStatus);
    }
    if (scanResult !== undefined) {
      updates.push('scan_result = ?');
      values.push(scanResult);
    }
    if (scannedAt !== undefined) {
      updates.push('scanned_at = ?');
      values.push(scannedAt);
    }
    if (storagePath !== undefined) {
      updates.push('storage_path = ?');
      values.push(storagePath);
    }
    if (!updates.length) return this.findById(id);
    values.push(id);
    await pool.execute(`UPDATE client_phi_documents SET ${updates.join(', ')} WHERE id = ?`, values);
    return this.findById(id);
  }

  static async updateLifecycleById({ id, exportedToEhrAt, exportedToEhrByUserId, removedAt, removedByUserId, removedReason, expiresAt }) {
    if (!id) return null;
    const updates = [];
    const values = [];
    if (exportedToEhrAt !== undefined) {
      updates.push('exported_to_ehr_at = ?');
      values.push(exportedToEhrAt);
    }
    if (exportedToEhrByUserId !== undefined) {
      updates.push('exported_to_ehr_by_user_id = ?');
      values.push(exportedToEhrByUserId);
    }
    if (removedAt !== undefined) {
      updates.push('removed_at = ?');
      values.push(removedAt);
    }
    if (removedByUserId !== undefined) {
      updates.push('removed_by_user_id = ?');
      values.push(removedByUserId);
    }
    if (removedReason !== undefined) {
      updates.push('removed_reason = ?');
      values.push(removedReason);
    }
    if (expiresAt !== undefined) {
      updates.push('expires_at = ?');
      values.push(expiresAt);
    }
    if (!updates.length) return this.findById(id);
    values.push(id);
    await pool.execute(`UPDATE client_phi_documents SET ${updates.join(', ')} WHERE id = ?`, values);
    return this.findById(id);
  }

  static async updateById(id, updates) {
    if (!id || !updates) return this.findById(id);
    const fields = [];
    const values = [];
    for (const [key, val] of Object.entries(updates)) {
      fields.push(`${key} = ?`);
      values.push(val);
    }
    if (!fields.length) return this.findById(id);
    values.push(id);
    await pool.execute(`UPDATE client_phi_documents SET ${fields.join(', ')} WHERE id = ?`, values);
    return this.findById(id);
  }
}

export default ClientPhiDocument;

