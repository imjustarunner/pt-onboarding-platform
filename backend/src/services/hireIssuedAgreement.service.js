import pool from '../config/database.js';
import StorageService from './storage.service.js';
import { readStoredSignedArtifact } from './storedSignedArtifact.service.js';
import { isEmploymentContract } from '../utils/contractSignatureFields.js';

const unavailable = () => Object.assign(new Error('The retained agreement for this assignment is unavailable. Ask People Operations to restore the original copy.'), { status: 409 });

// The caller authorizes the staff reader. Every source is bound to the employee’s
// own assignment. A library ID and a generated document ID can have the same number.
export async function readIssuedAgreement({ id, userId, agencyId, canReadSigned = false }, db = pool) {
  if (![id, userId, agencyId].every(n => Number.isSafeInteger(Number(n)) && Number(n) > 0)) return null;
  const [[task]] = await db.execute(`SELECT id,title,status,metadata,reference_id FROM tasks
    WHERE id=? AND assigned_to_user_id=? AND assigned_to_agency_id=? AND task_type='document'
      AND COALESCE(document_action_type,'') <> 'countersignature'`, [id,userId,agencyId]);
  if (!task || !isEmploymentContract(task.metadata)) return null;

  const [[signed]] = canReadSigned ? await db.execute(`SELECT user_id,signed_pdf_path,pdf_hash,signed_at FROM signed_documents
    WHERE task_id=? AND user_id=? AND (NULLIF(signed_pdf_path,'') IS NOT NULL OR NULLIF(pdf_hash,'') IS NOT NULL)
    ORDER BY signed_at DESC,id DESC LIMIT 1`, [id,userId]) : [[]];
  if (signed) {
    const bytes = await readStoredSignedArtifact(signed, {
      expectedSignerUserId: userId, readObjectBuffer: StorageService.readObjectBuffer.bind(StorageService)
    });
    return { bytes, filename: task.title + '.pdf', contentType: 'application/pdf', copy: 'signed' };
  }

  const meta = typeof task.metadata === 'string' ? JSON.parse(task.metadata) : task.metadata;
  const generated = !!(meta.contractGeneration || meta.autoFromSendPreHire);
  const [[specific]] = await db.execute(`SELECT template_type,html_content,file_path FROM user_specific_documents
    WHERE user_id=? AND (task_id=? OR (task_id IS NULL AND id=? AND ?=1 AND EXISTS (
      SELECT 1 FROM contract_generations g WHERE g.task_id=? AND g.candidate_user_id=? AND g.agency_id=?
        AND g.user_specific_document_id=user_specific_documents.id)))
    ORDER BY (task_id IS NOT NULL) DESC,id DESC LIMIT 1`, [userId,id,task.reference_id,Number(generated),id,userId,agencyId]);
  let html = specific?.template_type === 'html' ? specific.html_content : null;
  let file = specific?.template_type === 'pdf' ? specific.file_path : null;
  if (!html && !file && generated) {
    const [[generation]] = await db.execute(`SELECT rendered_html FROM contract_generations
      WHERE task_id=? AND candidate_user_id=? AND agency_id=? ORDER BY id DESC LIMIT 1`, [id,userId,agencyId]);
    html = generation?.rendered_html;
  } else if (!specific && !generated) {
    const [[personalized]] = await db.execute(`SELECT personalized_content,personalized_file_path FROM user_documents
      WHERE task_id=? AND user_id=? AND document_template_id=? ORDER BY id DESC LIMIT 1`, [id,userId,task.reference_id]);
    html = personalized?.personalized_content;
    file = personalized?.personalized_file_path;
  }
  if (!html && !file) throw unavailable();
  const copy = task.status === 'completed' ? 'issued-original' : 'issued';
  if (file) {
    let bytes;
    try {
      bytes = await StorageService.readObject(file);
    } catch (error) {
      if (Number(error.code) === 404 || error.code === 'ENOENT') throw unavailable();
      throw error;
    }
    if (!Buffer.isBuffer(bytes) || bytes.subarray(0,5).toString() !== '%PDF-') throw unavailable();
    return { bytes, filename: task.title + '.pdf', contentType: 'application/pdf', copy };
  }
  // JSON keeps the original markup inert in transit. The staff component renders
  // a sanitized reading view without starting a signing session or converting to PDF.
  return { bytes: Buffer.from(JSON.stringify({ html, copy })), filename: 'agreement.json', contentType: 'application/json', copy };
}
