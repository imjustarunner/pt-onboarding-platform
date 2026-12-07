import pool from '../config/database.js';
import Client from '../models/Client.model.js';
import ClientPhiDocument from '../models/ClientPhiDocument.model.js';
import StorageService from './storage.service.js';
import {queuePrivatePacketScan} from './privatePacketScanJob.service.js';
import {scanSessionMaterial} from './sessionMaterialScan.service.js';

export function isChartUpload(doc) {
  if (!doc || !Number(doc.client_id) || !Number(doc.uploaded_by_user_id) || Number(doc.is_encrypted)
    || doc.intake_submission_id || doc.referral_draft_id || doc.removed_at || doc.quarantine_path
    || (doc.expires_at && !(new Date(doc.expires_at).getTime() > Date.now()))
    || !['application/pdf','image/png','image/jpeg','image/jpg'].includes(doc.mime_type)
    || ['full_paper_enrollment','private_client_medical_history','session_supporting_material'].includes(doc.document_type)) return false;
  const [folder,org,client,file,...rest] = String(doc.storage_path || '').split('/');
  return folder === 'phi-documents' && org === String(doc.school_organization_id || 'unknown-org')
    && client === String(doc.client_id) && !!file && file !== '.' && file !== '..' && !rest.length;
}

// Both the web process and the private worker recheck the document before storing a verdict.
export async function scanChartUpload({clientId,documentId,marker=null}, deps={}) {
  const {db=pool,clients=Client,documents=ClientPhiDocument,storage=StorageService,scan=scanSessionMaterial}=deps;
  const doc=await documents.findById(documentId);
  if (!isChartUpload(doc) || Number(doc.client_id)!==Number(clientId) || ![null,'pending'].includes(doc.scan_status)
    || (doc.scan_result ?? null)!==marker) return {status:'skipped'};
  const client=await clients.findById(clientId);
  if (!client || Number(doc.agency_id)!==Number(client.agency_id)) return {status:'skipped'};
  const bytes=await storage.readObject(doc.storage_path);
  const result=await scan(bytes);
  if (!['clean','infected','pending'].includes(result?.status)) throw Error('Invalid private scan result');
  const [update]=await db.execute(`UPDATE client_phi_documents SET scan_status=?,scan_result=?,scanned_at=?,quarantine_path=?
    WHERE id=? AND client_id=? AND agency_id=? AND storage_path=? AND is_encrypted=0 AND removed_at IS NULL
    AND scan_result <=> ? AND COALESCE(scan_status,'pending')='pending' AND quarantine_path IS NULL
    AND (expires_at IS NULL OR expires_at>UTC_TIMESTAMP())`,
    [result.status,result.reason || null,result.status==='pending'?null:new Date(),result.status==='infected'?doc.storage_path:null,
      documentId,clientId,doc.agency_id,doc.storage_path,marker]);
  return {status:update.affectedRows?result.status:'skipped'};
}

export async function requestChartUploadScan(doc,actorId) {
  const scope={clientId:doc.client_id,documentId:doc.id};
  const queued=await queuePrivatePacketScan({doc,clientId:doc.client_id,actorId,kind:'chart_upload'});
  if (queued) return queued;
  if (!process.env.CLAMAV_SOCKET_PATH) return {status:'pending',message:'Private file scanning is unavailable. Retry when it is ready.'};
  return scanChartUpload({...scope,marker:doc.scan_result ?? null});
}
