import { chartOcrMode, requestOcrMode } from '../services/chartDocumentOcr.service.js';
import { visibleChartOcrDocuments } from './phiDocuments.controller.js';
import { validationResult } from 'express-validator';
import pool from '../config/database.js';
import Client from '../models/Client.model.js';
import ClientPhiDocument from '../models/ClientPhiDocument.model.js';
import ClientReferralOcr from '../models/ClientReferralOcr.model.js';
import ReferralPacketDraft from '../models/ReferralPacketDraft.model.js';
import User from '../models/User.model.js';
import StorageService from '../services/storage.service.js';
import DocumentEncryptionService from '../services/documentEncryption.service.js';
import ReferralOcrService from '../services/referralOcr.service.js';

async function getPacketOcrLanguageHint(agencyId) {
  if (!agencyId) return null;
  try {
    const [rows] = await pool.execute(`SELECT custom_parameters FROM agencies WHERE id = ?`, [agencyId]);
    const raw = rows?.[0]?.custom_parameters || null;
    if (!raw) return null;
    const custom = typeof raw === 'string' ? JSON.parse(raw) : raw;
    const hint = custom?.packet_ocr_config?.languageHint;
    return String(hint || '').trim() || null;
  } catch {
    return null;
  }
}

async function userCanAccessClient({ requestingUserId, requestingUserRole, client }) {
  if (requestingUserRole === 'super_admin') return true;
  const userAgencies = await User.getAgencies(requestingUserId);
  const userAgencyIds = userAgencies.map(a => a.id);
  return userAgencyIds.includes(client.agency_id) || userAgencyIds.includes(client.organization_id);
}

async function userCanAccessDraft({ requestingUserId, requestingUserRole, draft }) {
  if (requestingUserRole === 'super_admin') return true;
  const userAgencies = await User.getAgencies(requestingUserId);
  const userAgencyIds = userAgencies.map(a => a.id);
  return userAgencyIds.includes(draft.agency_id) || userAgencyIds.includes(draft.organization_id);
}

const normalizeNamePart = (value) => {
  const raw = String(value || '').replace(/[^A-Za-z]/g, '');
  if (!raw) return '';
  const part = raw.slice(0, 3);
  return part.charAt(0).toUpperCase() + part.slice(1).toLowerCase();
};

const buildAbbreviatedName = (firstName, lastName) => {
  const first = normalizeNamePart(firstName);
  const last = normalizeNamePart(lastName);
  return `${first}${last}`.trim();
};

const buildOcrAad = ({ clientId, requestId, phiDocumentId, mode }) =>
  JSON.stringify({
    type: 'referral_ocr',
    ...(mode ? {mode} : {}),
    clientId,
    requestId,
    phiDocumentId
  });

const hydrateRequest = async (request) => {
  if (!request) return null;
  const clean = {
    id: request.id,
    client_id: request.client_id,
    referral_draft_id: request.referral_draft_id || null,
    phi_document_id: request.phi_document_id,
    requested_by_user_id: request.requested_by_user_id,
    status: request.status,
    extractionMode: requestOcrMode(request),
    error_message: request.error_message,
    created_at: request.created_at,
    updated_at: request.updated_at,
    expires_at: request.expires_at,
    result_text: null
  };
  if (request.expires_at && !(new Date(request.expires_at).getTime() > Date.now())) {
    return {...clean,status:'expired',error_message:'Extracted text expired'};
  }
  if (request.status !== 'completed' || !request.result_text_encrypted || !request.is_encrypted) {
    return clean;
  }
  try {
    const binding = JSON.parse(request.encryption_aad);
    if (binding?.type !== 'referral_ocr' || Number(binding.requestId) !== Number(request.id)
      || Number(binding.phiDocumentId) !== Number(request.phi_document_id) || Number(binding.clientId) !== Number(request.client_id)) {
      throw Error('Source binding changed');
    }
    const decrypted = await DocumentEncryptionService.decryptBuffer({
      encryptedBuffer: request.result_text_encrypted,
      encryptionKeyId: request.encryption_key_id,
      encryptionWrappedKeyB64: request.encryption_wrapped_key,
      encryptionIvB64: request.encryption_iv,
      encryptionAuthTagB64: request.encryption_auth_tag,
      aad: request.encryption_aad
    });
    clean.result_text = decrypted.toString('utf8');
  } catch (e) {
    clean.error_message = 'Unable to decrypt extracted text';
    clean.status = 'failed';
  }
  return clean;
};

export const requestReferralOcr = async (req, res, next) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ error: { message: 'Validation failed', errors: errors.array() } });
    }

    const clientId = parseInt(req.params.clientId, 10);
    const draftId = parseInt(req.params.draftId, 10);
    const phiDocumentId = req.body?.phiDocumentId ? parseInt(req.body.phiDocumentId, 10) : null;
    if (!clientId && !draftId) return res.status(400).json({ error: { message: 'clientId or draftId is required' } });

    let client = null;
    let draft = null;
    if (clientId) {
      client = await Client.findById(clientId, { includeSensitive: true });
      if (!client) return res.status(404).json({ error: { message: 'Client not found' } });
      const allowed = await userCanAccessClient({ requestingUserId: req.user.id, requestingUserRole: req.user.role, client });
      if (!allowed) return res.status(403).json({ error: { message: 'Access denied' } });
    } else {
      draft = await ReferralPacketDraft.findById(draftId);
      if (!draft) return res.status(404).json({ error: { message: 'Referral draft not found' } });
      const allowed = await userCanAccessDraft({ requestingUserId: req.user.id, requestingUserRole: req.user.role, draft });
      if (!allowed) return res.status(403).json({ error: { message: 'Access denied' } });
    }

    const visibleDocs = clientId ? await visibleChartOcrDocuments(req,clientId) : null;
    let doc = null;
    if (phiDocumentId) {
      doc = visibleDocs ? visibleDocs.find(d => Number(d.id) === phiDocumentId) : await ClientPhiDocument.findById(phiDocumentId);
      const ownerMatches = clientId
        ? Number(doc?.client_id) === Number(clientId)
        : Number(doc?.referral_draft_id) === Number(draftId);
      if (!doc || !ownerMatches) {
        return res.status(404).json({ error: { message: 'PHI document not found for client' } });
      }
    } else {
      const docs = visibleDocs || await ClientPhiDocument.findByDraftId(draftId);
      doc = docs?.[0] || null;
    }

    if (!doc) {
      return res.status(404).json({ error: { message: 'No PHI document found for client' } });
    }

    const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
    if (req.body?.extractionMode === chartOcrMode) {
      if (!clientId || !phiDocumentId || doc.scan_status !== 'clean' || !['application/pdf','image/jpeg','image/jpg','image/png'].includes(doc.mime_type)) {
        return res.status(422).json({error:{message:'Choose a scanned PDF, JPG or PNG from this chart.'}});
      }
      const {request,reused} = await ClientReferralOcr.queueChartDocument({clientId,agencyId:client.agency_id,phiDocumentId,requestedByUserId:req.user.id,expiresAt});
      return res.status(reused ? 200 : 201).json({request:await hydrateRequest(request),reused});
    }
    const request = await ClientReferralOcr.create({
      clientId: clientId || null,
      referralDraftId: draftId || null,
      phiDocumentId: doc.id,
      requestedByUserId: req.user.id,
      status: 'queued',
      expiresAt
    });

    const hydrated = await hydrateRequest(request);
    res.status(201).json({ request: hydrated });
  } catch (error) {
    next(error);
  }
};

export const listReferralOcrRequests = async (req, res, next) => {
  try {
    const clientId = parseInt(req.params.clientId, 10);
    const draftId = parseInt(req.params.draftId, 10);
    if (!clientId && !draftId) return res.status(400).json({ error: { message: 'clientId or draftId is required' } });

    if (clientId) {
      const client = await Client.findById(clientId, { includeSensitive: true });
      if (!client) return res.status(404).json({ error: { message: 'Client not found' } });
      const allowed = await userCanAccessClient({ requestingUserId: req.user.id, requestingUserRole: req.user.role, client });
      if (!allowed) return res.status(403).json({ error: { message: 'Access denied' } });
    } else {
      const draft = await ReferralPacketDraft.findById(draftId);
      if (!draft) return res.status(404).json({ error: { message: 'Referral draft not found' } });
      const allowed = await userCanAccessDraft({ requestingUserId: req.user.id, requestingUserRole: req.user.role, draft });
      if (!allowed) return res.status(403).json({ error: { message: 'Access denied' } });
    }

    const visible = clientId ? new Set((await visibleChartOcrDocuments(req,clientId)).map(doc => Number(doc.id))) : null;
    const requests = clientId
      ? await ClientReferralOcr.findByClientId(clientId)
      : await ClientReferralOcr.findByDraftId(draftId);
    const now = Date.now();
    for (const r of requests || []) {
      if ((visible && !visible.has(Number(r.phi_document_id))) || !r?.expires_at) continue;
      const exp = new Date(r.expires_at).getTime();
      if (Number.isFinite(exp) && exp <= now && r.result_text_encrypted) {
        // Best-effort: purge expired text
        await ClientReferralOcr.updateById(r.id, {
          result_text_encrypted: null,
          is_encrypted: false,
          encryption_key_id: null,
          encryption_wrapped_key: null,
          encryption_iv: null,
          encryption_auth_tag: null,
          encryption_alg: null,
          encryption_aad: null,
          error_message: 'Extracted text expired',
          status: 'expired'
        });
      }
    }
    const refreshed = clientId
      ? await ClientReferralOcr.findByClientId(clientId)
      : await ClientReferralOcr.findByDraftId(draftId);
    const hydrated = [];
    for (const r of refreshed || []) {
      if (visible && !visible.has(Number(r.phi_document_id))) continue;
      hydrated.push(await hydrateRequest(r));
    }
    res.json({ requests: hydrated });
  } catch (error) {
    next(error);
  }
};

export const processReferralOcrRequest = async (req, res, next) => {
  try {
    const requestId = parseInt(req.params.requestId, 10);
    if (!requestId) return res.status(400).json({ error: { message: 'requestId is required' } });

    const request = await ClientReferralOcr.findById(requestId);
    const ownerMatches = req.params.clientId ? Number(req.params.clientId) === Number(request?.client_id)
      : Number(req.params.draftId) === Number(request?.referral_draft_id);
    if (!request || !ownerMatches) return res.status(404).json({ error: { message: 'OCR request not found' } });
    if (request.expires_at) {
      const exp = new Date(request.expires_at).getTime();
      if (Number.isFinite(exp) && exp <= Date.now()) {
        return res.status(410).json({ error: { message: 'OCR request expired. Please re-run extraction.' } });
      }
    }

    if (!request.client_id && !request.referral_draft_id) {
      return res.status(400).json({ error: { message: 'OCR request has no owner context' } });
    }

    let client = null;
    let draft = null;
    if (request.client_id) {
      client = await Client.findById(request.client_id, { includeSensitive: true });
      if (!client) return res.status(404).json({ error: { message: 'Client not found' } });
      const allowed = await userCanAccessClient({ requestingUserId: req.user.id, requestingUserRole: req.user.role, client });
      if (!allowed) return res.status(403).json({ error: { message: 'Access denied' } });
    } else {
      draft = await ReferralPacketDraft.findById(request.referral_draft_id);
      if (!draft) return res.status(404).json({ error: { message: 'Referral draft not found' } });
      const allowed = await userCanAccessDraft({ requestingUserId: req.user.id, requestingUserRole: req.user.role, draft });
      if (!allowed) return res.status(403).json({ error: { message: 'Access denied' } });
    }

    const sourceDocument = async () => {
      if (client) return (await visibleChartOcrDocuments(req,client.id)).find(d => Number(d.id) === Number(request.phi_document_id));
      const doc = await ClientPhiDocument.findById(request.phi_document_id);
      return doc && Number(doc.referral_draft_id) === Number(draft.id) && !doc.removed_at && !doc.quarantine_path && (!doc.scan_status || doc.scan_status === 'clean') ? doc : null;
    };
    const doc = await sourceDocument();
    if (!doc) return res.status(404).json({ error: { message: 'PHI document not found' } });
    const mode = requestOcrMode(request);
    if (mode && doc.scan_status !== 'clean') return res.status(409).json({error:{message:'Document scan is pending.'}});
    if (request.status !== 'queued') return res.json({request:await hydrateRequest(request)});
    const claimed = await ClientReferralOcr.updateById(requestId, { status:'processing',error_message:null }, {expectedStatus:'queued'});
    if (!claimed) return res.json({request:await hydrateRequest(await ClientReferralOcr.findById(requestId))});
    try {
      const stored = await StorageService.readObject(doc.storage_path);
      const buffer = doc.is_encrypted ? await DocumentEncryptionService.decryptPhiDocumentBuffer(doc,stored,name=>StorageService.sanitizeFilename(name)) : stored;
      const languageHint = await getPacketOcrLanguageHint(client?.agency_id || draft?.agency_id || null);
      const text = await ReferralOcrService.extractText({buffer,mimeType:doc.mime_type,languageHint,wholeDocument:mode === chartOcrMode});
      if (!await sourceDocument()) throw Object.assign(new Error('The source is no longer available.'),{status:403});
      const aad = buildOcrAad({
        clientId: request.client_id,
        requestId,
        phiDocumentId: request.phi_document_id, mode
      });
      const encrypted = await DocumentEncryptionService.encryptBuffer(Buffer.from(String(text || ''), 'utf8'), {
        aad
      });
      await ClientReferralOcr.updateById(requestId, {
        status: 'completed',
        result_text_encrypted: encrypted.encryptedBuffer,
        is_encrypted: true,
        encryption_key_id: encrypted.encryptionKeyId,
        encryption_wrapped_key: encrypted.encryptionWrappedKeyB64,
        encryption_iv: encrypted.encryptionIvB64,
        encryption_auth_tag: encrypted.encryptionAuthTagB64,
        encryption_alg: encrypted.encryptionAlg,
        encryption_aad: aad,
        error_message: null
      }, {expectedStatus:'processing'});
    } catch (e) {
      await ClientReferralOcr.updateById(requestId, { status: 'failed', error_message:'Extraction could not finish. Retry the document.' }, {expectedStatus:'processing'});
      if (e.status === 403 || e.status === 404) throw e;
    }

    const updated = await ClientReferralOcr.findById(requestId);
    const hydrated = await hydrateRequest(updated);
    res.json({ request: hydrated });
  } catch (error) {
    next(error);
  }
};

export const setReferralProfileInitials = async (req, res, next) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ error: { message: 'Validation failed', errors: errors.array() } });
    }

    const clientId = parseInt(req.params.clientId, 10);
    const draftId = parseInt(req.params.draftId, 10);
    if (!clientId && !draftId) return res.status(400).json({ error: { message: 'clientId or draftId is required' } });

    const firstName = String(req.body?.firstName || '').trim();
    const lastName = String(req.body?.lastName || '').trim();
    if (!firstName || !lastName) {
      return res.status(400).json({ error: { message: 'firstName and lastName are required' } });
    }

    const initials = buildAbbreviatedName(firstName, lastName);
    if (!initials) {
      return res.status(400).json({ error: { message: 'Unable to generate abbreviated initials' } });
    }

    if (clientId) {
      const client = await Client.findById(clientId, { includeSensitive: true });
      if (!client) return res.status(404).json({ error: { message: 'Client not found' } });
      const allowed = await userCanAccessClient({ requestingUserId: req.user.id, requestingUserRole: req.user.role, client });
      if (!allowed) return res.status(403).json({ error: { message: 'Access denied' } });
      await Client.update(clientId, { initials }, req.user.id);
      const updated = await Client.findById(clientId, { includeSensitive: true });
      return res.json({ client: updated, initials });
    }

    const draft = await ReferralPacketDraft.findById(draftId);
    if (!draft) return res.status(404).json({ error: { message: 'Referral draft not found' } });
    const allowed = await userCanAccessDraft({ requestingUserId: req.user.id, requestingUserRole: req.user.role, draft });
    if (!allowed) return res.status(403).json({ error: { message: 'Access denied' } });
    const updatedDraft = await ReferralPacketDraft.updateById(draftId, {
      first_name: firstName,
      last_name: lastName,
      initials
    });
    return res.json({ draft: updatedDraft, initials });
  } catch (error) {
    next(error);
  }
};

export const clearReferralOcrResult = async (req, res, next) => {
  try {
    const clientId = parseInt(req.params.clientId, 10);
    const draftId = parseInt(req.params.draftId, 10);
    const requestId = parseInt(req.params.requestId, 10);
    if (!clientId && !draftId) return res.status(400).json({ error: { message: 'clientId or draftId is required' } });
    if (!requestId) return res.status(400).json({ error: { message: 'requestId is required' } });

    const request = await ClientReferralOcr.findById(requestId);
    const ownerMatches = clientId
      ? Number(request?.client_id) === Number(clientId)
      : Number(request?.referral_draft_id) === Number(draftId);
    if (!request || !ownerMatches) {
      return res.status(404).json({ error: { message: 'OCR request not found' } });
    }

    if (clientId) {
      const client = await Client.findById(clientId, { includeSensitive: true });
      if (!client) return res.status(404).json({ error: { message: 'Client not found' } });
      const allowed = await userCanAccessClient({ requestingUserId: req.user.id, requestingUserRole: req.user.role, client });
      if (!allowed) return res.status(403).json({ error: { message: 'Access denied' } });
    } else {
      const draft = await ReferralPacketDraft.findById(draftId);
      if (!draft) return res.status(404).json({ error: { message: 'Referral draft not found' } });
      const allowed = await userCanAccessDraft({ requestingUserId: req.user.id, requestingUserRole: req.user.role, draft });
      if (!allowed) return res.status(403).json({ error: { message: 'Access denied' } });
    }

    if (clientId && !(await visibleChartOcrDocuments(req,clientId)).some(d => Number(d.id) === Number(request.phi_document_id))) {
      return res.status(404).json({error:{message:'OCR request not found'}});
    }
    const updated = await ClientReferralOcr.updateById(requestId, {
      result_text_encrypted: null,
      is_encrypted: false,
      encryption_key_id: null,
      encryption_wrapped_key: null,
      encryption_iv: null,
      encryption_auth_tag: null,
      encryption_alg: null,
      encryption_aad: null,
      error_message: 'Extracted text cleared',
      status: 'cleared'
    });
    const hydrated = await hydrateRequest(updated);
    res.json({ request: hydrated, cleared: true });
  } catch (error) {
    next(error);
  }
};
