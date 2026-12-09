import pool from '../config/database.js';
import { withPaperProcessingClientLock } from './paperProcessingSource.service.js';

const fail = (message, status = 409) => Object.assign(new Error(message), { status });

/** Correct an unprocessed upload without deleting its source, draft or audit history. */
export async function classifySchoolSupportingDocument({ clientId, agencyId, documentId, actorId }, db = pool) {
  return withPaperProcessingClientLock(clientId, async connection => {
    let taskLock;
    try {
      await connection.beginTransaction();
      const [[client]] = await connection.execute(
        'SELECT id,agency_id,organization_id,onboarding_docs_json FROM clients WHERE id=? AND agency_id=? FOR UPDATE',
        [clientId, agencyId]);
      if (!client) throw fail('Client not found in this agency.', 404);
      const [[document]] = await connection.execute(`SELECT p.id,p.document_type,p.scan_status,d.id AS draft_id
        FROM client_phi_documents p JOIN referral_packet_upload_drafts d ON d.phi_document_id=p.id
          AND d.created_client_id=p.client_id AND d.agency_id=p.agency_id AND d.status='submitted'
        WHERE p.id=? AND p.client_id=? AND p.agency_id=? AND p.school_organization_id=? AND p.removed_at IS NULL
        LIMIT 1 FOR UPDATE`, [documentId, clientId, agencyId, client.organization_id]);
      if (!document) throw fail('This school upload is not available for this client.', 404);
      if (document.scan_status !== 'clean') throw fail('Complete the private file check before saving this upload as a supporting document.');
      const docs = typeof client.onboarding_docs_json === 'string'
        ? JSON.parse(client.onboarding_docs_json || '{}') : client.onboarding_docs_json || {};
      const currentId = Number(docs.paperPacketSource?.documentId || docs.paperProcessing?.documentId);
      if (currentId && currentId !== Number(documentId)) throw fail('The packet source changed. Reopen the current upload.');
      if (!currentId) {
        const [[latest]] = await connection.execute(`SELECT p.id FROM client_phi_documents p
          JOIN referral_packet_upload_drafts d ON d.phi_document_id=p.id AND d.created_client_id=p.client_id
            AND d.agency_id=p.agency_id AND d.status='submitted'
          WHERE p.client_id=? AND p.agency_id=? AND p.school_organization_id=? AND p.removed_at IS NULL
            AND COALESCE(p.document_type,'') <> 'school_supporting_document'
          ORDER BY p.uploaded_at DESC,p.id DESC LIMIT 1`, [clientId, agencyId, client.organization_id]);
        if (Number(latest?.id) !== Number(documentId)) throw fail('The packet source changed. Reopen the current upload.');
      }
      if (docs.paperProcessing?.processedAt) throw fail('This packet has already been processed. Its consent review must remain on file.');
      if (document.document_type === 'school_supporting_document') {
        await connection.commit();
        return { ok: true, alreadyClassified: true, documentId: Number(documentId) };
      }
      taskLock = `paper-task:${Number(document.draft_id)}`;
      const [[lock]] = await connection.execute('SELECT GET_LOCK(?,5) AS acquired', [taskLock]);
      if (Number(lock?.acquired) !== 1) { taskLock = null; throw fail('This upload is being updated. Please refresh and retry.'); }
      const source = { ...docs.paperPacketSource, documentId: Number(documentId), draftId: Number(document.draft_id),
        classification: 'supporting_document', classifiedAt: new Date().toISOString(), classifiedByUserId: Number(actorId) };
      await connection.execute('UPDATE client_phi_documents SET document_type=? WHERE id=? AND client_id=? AND agency_id=?',
        ['school_supporting_document', documentId, clientId, agencyId]);
      await connection.execute('UPDATE clients SET onboarding_docs_json=?,updated_by_user_id=? WHERE id=? AND agency_id=?',
        [JSON.stringify({ ...docs, paperPacketSource: source }), actorId, clientId, agencyId]);
      const [tasks] = await connection.execute(`SELECT id FROM tasks
        WHERE source_ref_type='paper_packet_processing' AND source_ref_id=? AND assigned_to_agency_id=?
          AND status NOT IN ('completed','overridden') FOR UPDATE`, [String(document.draft_id), agencyId]);
      await connection.execute(`UPDATE tasks SET status='overridden',updated_at=NOW()
        WHERE source_ref_type='paper_packet_processing' AND source_ref_id=? AND assigned_to_agency_id=?
          AND status NOT IN ('completed','overridden')`, [String(document.draft_id), agencyId]);
      for (const task of tasks) await connection.execute(`INSERT INTO task_audit_log
        (task_id,action_type,actor_user_id,metadata) VALUES (?,'overridden',?,?)`,
        [task.id, actorId, JSON.stringify({reason:'supporting_document',clientId:Number(clientId),documentId:Number(documentId)})]);
      await connection.execute(`INSERT INTO client_status_history
        (client_id,changed_by_user_id,field_changed,from_value,to_value,note)
        VALUES (?,?,'school_document_classification',?,'school_supporting_document',?)`,
        [clientId, actorId, document.document_type || 'paper_packet', `Document #${Number(documentId)} retained as a supporting document; paper processing task closed.`]);
      await connection.commit();
      return { ok: true, documentId: Number(documentId) };
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      if (taskLock) await connection.execute('SELECT RELEASE_LOCK(?)', [taskLock]);
    }
  }, db);
}

const ALLOWED_DOCUMENT_CLASSIFICATIONS = Object.freeze({
  enrollment_packet: 'paper_enrollment_packet',
  supporting_document: 'school_supporting_document',
  client_document: 'client_document'
});

/**
 * Reclassify any active client PHI document (for example, promote a supporting
 * document or general upload to an enrollment packet, or demote an unprocessed
 * enrollment packet back to a supporting document) with full audit history.
 */
export async function reclassifyClientDocument({ clientId, agencyId, documentId, classification, actorId }, db = pool) {
  const targetDocumentType = ALLOWED_DOCUMENT_CLASSIFICATIONS[String(classification || '').trim()];
  if (!targetDocumentType) {
    throw fail('Choose a supported document classification (enrollment_packet, supporting_document, or client_document).', 400);
  }
  return withPaperProcessingClientLock(clientId, async (connection) => {
    try {
      await connection.beginTransaction();
      const [[client]] = await connection.execute(
        'SELECT id,agency_id,organization_id,onboarding_docs_json FROM clients WHERE id=? AND agency_id=? FOR UPDATE',
        [clientId, agencyId]
      );
      if (!client) throw fail('Client not found in this agency.', 404);
      const [[document]] = await connection.execute(
        `SELECT p.id, p.document_type, p.scan_status, p.referral_draft_id
           FROM client_phi_documents p
          WHERE p.id=? AND p.client_id=? AND p.agency_id=? AND p.removed_at IS NULL
          LIMIT 1 FOR UPDATE`,
        [documentId, clientId, agencyId]
      );
      if (!document) throw fail('Document not found for this client.', 404);
      const docs = typeof client.onboarding_docs_json === 'string'
        ? JSON.parse(client.onboarding_docs_json || '{}')
        : (client.onboarding_docs_json || {});
      const processedDocId = Number(docs.paperProcessing?.documentId || 0);
      if (
        docs.paperProcessing?.processedAt
        && processedDocId === Number(documentId)
        && classification !== 'enrollment_packet'
      ) {
        throw fail('This enrollment packet has already been processed. Its consent review must remain on file.', 409);
      }
      const previousType = document.document_type || 'client_document';
      if (previousType === targetDocumentType && (
        classification !== 'enrollment_packet'
        || Number(docs.paperPacketSource?.documentId) === Number(documentId)
      )) {
        await connection.commit();
        return { ok: true, alreadyClassified: true, documentId: Number(documentId), documentType: targetDocumentType, classification };
      }

      await connection.execute(
        'UPDATE client_phi_documents SET document_type=? WHERE id=? AND client_id=? AND agency_id=?',
        [targetDocumentType, documentId, clientId, agencyId]
      );

      const nextDocs = { ...docs };
      const nowIso = new Date().toISOString();
      if (classification === 'enrollment_packet') {
        nextDocs.paperPacketSource = {
          ...(docs.paperPacketSource || {}),
          documentId: Number(documentId),
          draftId: Number(document.referral_draft_id || docs.paperPacketSource?.draftId || 0) || null,
          classification: 'enrollment_packet',
          classifiedAt: nowIso,
          classifiedByUserId: Number(actorId)
        };
      } else if (Number(docs.paperPacketSource?.documentId) === Number(documentId)) {
        nextDocs.paperPacketSource = {
          ...(docs.paperPacketSource || {}),
          documentId: Number(documentId),
          classification,
          classifiedAt: nowIso,
          classifiedByUserId: Number(actorId)
        };
      }

      await connection.execute(
        'UPDATE clients SET onboarding_docs_json=?, updated_by_user_id=? WHERE id=? AND agency_id=?',
        [JSON.stringify(nextDocs), actorId, clientId, agencyId]
      );

      await connection.execute(
        `INSERT INTO client_status_history
          (client_id, changed_by_user_id, field_changed, from_value, to_value, note)
         VALUES (?, ?, 'school_document_classification', ?, ?, ?)`,
        [
          clientId,
          actorId,
          previousType,
          targetDocumentType,
          `Document #${Number(documentId)} reclassified from ${previousType} to ${targetDocumentType}.`
        ]
      );

      await connection.commit();
      return {
        ok: true,
        alreadyClassified: false,
        documentId: Number(documentId),
        documentType: targetDocumentType,
        classification
      };
    } catch (error) {
      await connection.rollback();
      throw error;
    }
  }, db);
}
