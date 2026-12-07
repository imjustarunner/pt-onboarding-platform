import { createHash } from 'node:crypto';
import ClientPhiDocument from '../models/ClientPhiDocument.model.js';
import ClientReferralOcr from '../models/ClientReferralOcr.model.js';
import DocumentEncryptionService from './documentEncryption.service.js';
import { extractDiagnosisEvidence } from './importedDiagnosisEvidence.service.js';
import { importedClinicalSourceDate } from '../utils/importedClinicalSourceDate.js';

const unavailable = () => Object.assign(new Error('This extracted document is unavailable for intake review.'), { status: 409 });
export function intakeSourcePreview({ text, clientId, agencyId, actorId, serviceCode, document = null }) {
  if (typeof text !== 'string' || !text.trim() || text.length > 200000) throw Object.assign(new Error('Choose a source with 1 to 200,000 characters.'), { status: 422 });
  if (!['90791','H0031'].includes(serviceCode)) throw Object.assign(new Error('Choose the intake service documented by the source.'), { status: 422 });
  const sourceHash = createHash('sha256').update(text).digest('hex');
  const fingerprint = createHash('sha256').update(JSON.stringify([1, agencyId, clientId, actorId, serviceCode, document, sourceHash])).digest('hex');
  const normalized = text.trim();
  const { diagnoses, unresolved } = extractDiagnosisEvidence(normalized);
  return { text: normalized, fingerprint, sourceHash, serviceCode, document, diagnoses, unresolved, sourceDate: importedClinicalSourceDate(normalized, { allowGenericDate: false }) };
}

// An OCR request can be attached to a referral packet, private document, another
// child, or an older file. Only a completed directly chart-bound record qualifies.
export async function readIntakeOcrSource({ clientId, agencyId, requestId, documentId }) {
  const request = await ClientReferralOcr.findById(requestId);
  const doc = await ClientPhiDocument.findById(documentId);
  if (!request || !doc || Number(request.id) !== requestId || Number(doc.id) !== documentId
    || Number(request.client_id) !== clientId || Number(doc.client_id) !== clientId || Number(doc.agency_id) !== agencyId
    || Number(request.phi_document_id) !== documentId || request.referral_draft_id || doc.referral_draft_id || doc.intake_submission_id
    || doc.removed_at || doc.quarantine_path || (doc.expires_at && !(new Date(doc.expires_at).getTime() > Date.now()))
    || doc.scan_status !== 'clean' || !/^(client_document|general_document|assessment|other)$/i.test(doc.document_type || '')
    || request.status !== 'completed' || !request.is_encrypted || !request.result_text_encrypted
    || !request.expires_at || !(new Date(request.expires_at).getTime() > Date.now())) throw unavailable();
  let binding;
  try { binding = JSON.parse(request.encryption_aad); } catch { throw unavailable(); }
  if (binding?.mode !== 'whole_document') throw Object.assign(new Error('Extract the whole document before reviewing it as an intake.'), {status:409});
  if (binding?.type !== 'referral_ocr' || Number(binding.clientId) !== clientId || Number(binding.requestId) !== requestId || Number(binding.phiDocumentId) !== documentId) throw unavailable();
  const bytes = await DocumentEncryptionService.decryptBuffer({ encryptedBuffer: request.result_text_encrypted, encryptionKeyId: request.encryption_key_id,
    encryptionWrappedKeyB64: request.encryption_wrapped_key, encryptionIvB64: request.encryption_iv,
    encryptionAuthTagB64: request.encryption_auth_tag, aad: request.encryption_aad });
  return { text: bytes.toString('utf8'), document: { documentId, requestId } };
}
