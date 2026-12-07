import {isChartUpload,requestChartUploadScan} from '../services/chartUploadScan.service.js';
import { supervisorCanAccessClient } from '../utils/supervisorSchoolAccess.js';
import { canReadClientCareContext } from '../services/clientCareReadAccess.service.js';
import { providerHasDirectClientAssignment as sharedProviderHasAssignedClientAccess, userHasClientScopeMembership } from '../services/clientRecordAccess.service.js';
import {handleSchoolChartAttachment} from '../services/schoolChartAttachment.service.js';
import { hasScreeningDocumentRead } from '../services/h0002DocumentAccess.service.js';
import Client from '../models/Client.model.js';
import { withMedicalArchiveUpload } from '../services/medicalArchiveUpload.service.js';
import {clientAccess as clinicalClientAccess} from '../services/safetyPlans/access.js';
import ClientPhiDocument from '../models/ClientPhiDocument.model.js';
import ReferralPacketDraft from '../models/ReferralPacketDraft.model.js';
import ClientGuardian from '../models/ClientGuardian.model.js';
import ClientSchoolStaffRoiAccess, { isRoiExpired } from '../models/ClientSchoolStaffRoiAccess.model.js';
import {
  schoolStaffCanCollaborateFromState,
  schoolStaffHidesReferralPackets,
  schoolStaffOwnDocumentsOnly
} from '../utils/schoolStaffRoiLabels.js';
import StorageService from '../services/storage.service.js';
import User from '../models/User.model.js';
import pool from '../config/database.js';
import { receiveClientDocument } from '../middleware/clientDocumentUpload.middleware.js';
import DocumentEncryptionService from '../services/documentEncryption.service.js';
import PhiDocumentAuditLog from '../models/PhiDocumentAuditLog.model.js';
import { decryptIntakeSubmissionRows } from '../services/intakeResponsesEncryption.service.js';
import IntakeLink from '../models/IntakeLink.model.js';
import {
  assembleClientChartArtifacts,
  scopedSchoolUploadArtifacts,
  renderChartArtifactView
} from '../services/clientChartArtifacts.service.js';

function parseJsonMaybe(value) {
  if (!value) return null;
  if (typeof value === 'object') return value;
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
}

function isClinicalSummaryPhiDoc(doc) {
  const title = String(doc?.document_title || '').toLowerCase();
  const type = String(doc?.document_type || '').toLowerCase();
  return title.includes('clinical') || type.includes('clinical');
}

function clinicalSummaryLooksEmpty(text) {
  const raw = String(text || '').trim();
  if (!raw) return true;
  return /no clinical responses captured/i.test(raw);
}

async function rebuildClinicalSummaryFromSubmission({ doc, intakeData = null, link = null, primaryClientId = null }) {
  const submissionId = Number(doc?.intake_submission_id || 0);
  const clientId = Number(doc?.client_id || 0);
  if (!submissionId) return null;

  let submissionRow = null;
  if (!intakeData || !link) {
    const [rows] = await pool.execute(
      `SELECT id, intake_link_id, intake_data, payload_encrypted, payload_iv_b64,
              payload_auth_tag_b64, payload_key_id, client_id
       FROM intake_submissions
       WHERE id = ?
       LIMIT 1`,
      [submissionId]
    );
    decryptIntakeSubmissionRows(rows);
    submissionRow = rows?.[0] || null;
  }

  const resolvedIntakeData = intakeData || parseJsonMaybe(submissionRow?.intake_data);
  if (!resolvedIntakeData) return null;

  let resolvedLink = link;
  const linkId = Number(submissionRow?.intake_link_id || link?.id || 0);
  if (!resolvedLink && linkId) {
    resolvedLink = await IntakeLink.findById(linkId);
  }
  if (!resolvedLink) return null;

  let clientIndex = null;
  let clientIdsForSubmission = [];
  if (clientId) {
    try {
      const [iscRows] = await pool.execute(
        `SELECT client_id FROM intake_submission_clients WHERE intake_submission_id = ? ORDER BY id ASC`,
        [submissionId]
      );
      const ids = (iscRows || []).map((row) => Number(row?.client_id || 0));
      clientIdsForSubmission = ids;
      const idx = ids.indexOf(clientId);
      if (idx >= 0) clientIndex = idx;
    } catch {
      // older DBs may not have the join table
    }
  }

  const { buildClinicalSummaryText } = await import('./publicIntake.controller.js');
  const rebuilt = buildClinicalSummaryText({
    link: resolvedLink,
    intakeData: resolvedIntakeData,
    clientIndex,
    sourceContext: { targetClientId: clientId, clientIdsForSubmission, primaryClientId: primaryClientId ?? submissionRow?.client_id }
  });
  return String(rebuilt || '').trim() || null;
}

async function resolveClinicalSummaryText({ doc, storedText, intakeData = null, link = null, primaryClientId = null }) {
  if (!isClinicalSummaryPhiDoc(doc) || !doc?.intake_submission_id) return storedText;
  try {
    const rebuilt = await rebuildClinicalSummaryFromSubmission({ doc, intakeData, link, primaryClientId });
    if (!rebuilt) return 'The original enrollment source or client association is unavailable. Review the completed packet and verify this client’s answers before using an automatic clinical summary.';
    return rebuilt;
  } catch (err) {
    console.warn('[phiDocuments] clinical summary rebuild failed:', err?.message);
  }
  return 'The original enrollment source or client association is unavailable. Review the completed packet and verify this client’s answers before using an automatic clinical summary.';
}

async function providerHasAssignedClientAccess({ requestingUserId, client }) {
  return sharedProviderHasAssignedClientAccess({ userId: requestingUserId, clientId: client?.id, client });
}

async function userCanAccessClient({ requestingUserId, requestingUserRole, client, requireDocumentAccess = false, supervisorRead = false }) {
  const normalizedRole = String(requestingUserRole || '').toLowerCase();
  if (normalizedRole === 'super_admin') return true;
  if (normalizedRole === 'client_guardian') {
    const linkedClients = await ClientGuardian.listClientsForGuardian({ guardianUserId: requestingUserId });
    return (linkedClients || []).some((entry) => Number(entry?.client_id) === Number(client?.id));
  }
  if (normalizedRole === 'school_staff') {
    return ClientSchoolStaffRoiAccess.schoolStaffHasActiveRoiAccess({
      clientId: client?.id,
      schoolOrganizationId: client?.organization_id || client?.school_organization_id,
      schoolStaffUserId: requestingUserId,
      requireDocumentAccess
    });
  }
  if (normalizedRole === 'supervisor') {
    return supervisorRead && await userHasClientScopeMembership({ userId: requestingUserId, client })
      && await supervisorCanAccessClient({ supervisorUserId: requestingUserId, client });
  }
  if (supervisorRead && ['provider', 'provider_plus', 'intern', 'intern_plus', 'facilitator', 'qbha'].includes(normalizedRole)) {
    return canReadClientCareContext({ userId: requestingUserId, role: normalizedRole, client });
  }
  if (normalizedRole === 'provider' || normalizedRole === 'provider_plus') {
    return providerHasAssignedClientAccess({ requestingUserId, client });
  }
  const userAgencies = await User.getAgencies(requestingUserId);
  const userAgencyIds = userAgencies.map(a => Number(a.id));
  return userAgencyIds.includes(Number(client.agency_id)) || userAgencyIds.includes(Number(client.organization_id));
}

export function canReadIntakeSourceDocument(user, client) {
  return userCanAccessClient({ requestingUserId: user.id, requestingUserRole: user.role, client, requireDocumentAccess: true, supervisorRead: true });
}

async function resolveSchoolStaffAccessStateForClient({ requestingUserId, requestingUserRole, client }) {
  const normalizedRole = String(requestingUserRole || '').toLowerCase();
  if (normalizedRole !== 'school_staff') return 'none';
  const schoolOrgId = client?.organization_id || client?.school_organization_id;
  const roiState = await ClientSchoolStaffRoiAccess.resolveSchoolStaffClientAccessState({ clientId: client?.id, schoolOrganizationId: schoolOrgId, schoolStaffUserId: requestingUserId });
  if (roiState === 'denied' || roiState === 'expired') return roiState;
  if (isRoiExpired(client?.roi_expires_at)) return 'expired';
  const user = await User.findById(requestingUserId);
  const emails = [user?.email, user?.work_email, user?.username, user?.personal_email]
    .map((v) => String(v || '').trim().toLowerCase())
    .filter((v) => v.includes('@'));
  if (schoolOrgId && emails.length) {
    try {
      const placeholders = emails.map(() => '?').join(',');
      const [rows] = await pool.execute(
        `SELECT 1
         FROM school_contacts
         WHERE school_organization_id = ?
           AND LOWER(TRIM(email)) IN (${placeholders})
           AND is_scheduler = 1
         LIMIT 1`,
        [schoolOrgId, ...emails]
      );
      if (rows?.[0]) return 'limited';
    } catch (e) {
      if (e?.code !== 'ER_BAD_FIELD_ERROR' && e?.code !== 'ER_NO_SUCH_TABLE') throw e;
    }
  }
  return roiState;
}

function isSchoolStaffOwnDocumentScope({ requestingUserRole, schoolStaffAccessState }) {
  return String(requestingUserRole || '').toLowerCase() === 'school_staff'
    && schoolStaffOwnDocumentsOnly(schoolStaffAccessState);
}

function schoolStaffMayUsePhi(state) {
  return schoolStaffCanCollaborateFromState(state);
}

function isReferralPacketPhiDocument(doc) {
  if (!doc) return false;
  const type = String(doc.document_type || '').toLowerCase();
  if (type === 'school_supporting_document') return false;
  if (doc.referral_draft_id || doc.intake_submission_id) return true;
  if (type.includes('referral') || type.includes('packet')) return true;
  const path = String(doc.storage_path || '').toLowerCase();
  if (path.includes('referrals_quarantine') || path.includes('intake-packet') || path.includes('intake_packet')) {
    return true;
  }
  const name = `${doc.original_name || ''} ${doc.document_title || ''}`.toLowerCase();
  return name.includes('referral packet')
    || name.includes('school roi')
    || name.includes('signed roi')
    || name.includes('paquete de referencia');
}

function filterPhiDocsForSchoolStaff(docs, { userId, state }) {
  const list = Array.isArray(docs) ? docs : [];
  if (String(state || '').toLowerCase() === 'roi_docs') return list;
  const uid = Number(userId || 0);
  const own = list.filter((doc) => Number(doc?.uploaded_by_user_id || 0) === uid);
  if (schoolStaffHidesReferralPackets(state)) {
    return own.filter((doc) => !isReferralPacketPhiDocument(doc));
  }
  return own;
}

function schoolStaffMayOpenPhiDocument(doc, { userId, state }) {
  if (String(state || '').toLowerCase() === 'roi_docs') return true;
  if (!schoolStaffMayUsePhi(state)) return false;
  if (Number(doc?.uploaded_by_user_id || 0) !== Number(userId || 0)) return false;
  if (schoolStaffHidesReferralPackets(state) && isReferralPacketPhiDocument(doc)) return false;
  return true;
}

export const uploadClientPhiDocument = [
  receiveClientDocument,
  async (req, res, next) => {
    try {
      const clientId = parseInt(req.params.clientId, 10);
      if (!clientId) return res.status(400).json({ error: { message: 'clientId is required' } });
      if (!req.file) return res.status(400).json({ error: { message: 'No file uploaded' } });

      const client = await Client.findById(clientId, { includeSensitive: true });
      if (!client) return res.status(404).json({ error: { message: 'Client not found' } });

      const schoolStaffAccessState = await resolveSchoolStaffAccessStateForClient({
        requestingUserId: req.user.id,
        requestingUserRole: req.user.role,
        client
      });
      const isSchoolStaff = String(req.user?.role || '').toLowerCase() === 'school_staff';
      const allowed = isSchoolStaff
        ? schoolStaffMayUsePhi(schoolStaffAccessState)
        : await userCanAccessClient({
            requestingUserId: req.user.id,
            requestingUserRole: req.user.role,
            client,
            requireDocumentAccess: true
          });
      if (!allowed) return res.status(403).json({ error: { message: 'Access denied' } });

      if(['provider','provider_plus','intern','intern_plus','supervisor','facilitator','qbha'].includes(String(req.user.role||'')))await clinicalClientAccess(req.user,clientId,{write:true});
      const documentTitle = req.body?.documentTitle ? String(req.body.documentTitle).trim().slice(0, 255) : req.body?.documentType==='full_paper_enrollment'?'Full paper enrollment':null;
      const documentType = req.body?.documentType ? String(req.body.documentType).trim().slice(0, 80) : isSchoolStaff?'school_staff_attachment':null;
      if(documentType==='private_client_medical_history')return res.status(403).json({error:{message:'Use the private client chart history upload.'}});
      return await withMedicalArchiveUpload({ agencyId: client.agency_id, clientId, documentTitle, documentType, file: req.file }, async (archiveDescriptor, existingDocument) => {
        if (existingDocument) {let followup=null;try{followup=await handleSchoolChartAttachment({client,document:existingDocument,user:req.user});}catch{followup={operationalFollowupPending:true};}return res.status(200).json({ document: existingDocument, reused: true,...followup });}
        const sanitizedFilename = StorageService.sanitizeFilename(req.file.originalname);
        const timestamp = Date.now();
        const randomId = Math.random().toString(36).substring(7);
        const orgId = client.organization_id || client.school_organization_id || null;
        const fileName = `phi-documents/${orgId || 'unknown-org'}/${clientId}/${archiveDescriptor?.filename || `${timestamp}-${randomId}-${sanitizedFilename}`}`;

        const bucket = await StorageService.getGCSBucket();
        const file = bucket.file(fileName);
        await file.save(req.file.buffer, {
          contentType: req.file.mimetype,
          metadata: {
            clientId: String(clientId),
            agencyId: String(client.agency_id),
            organizationId: String(orgId || ''),
            uploadedByUserId: String(req.user.id),
            uploadType: 'client_documentation',
            ...(archiveDescriptor ? { archiveContentSha256: archiveDescriptor.contentSha256 } : {}),
            uploadedAt: new Date().toISOString()
          }
        });

        let phiDoc = null;
        try {
          phiDoc = await ClientPhiDocument.create({
            clientId,
            agencyId: client.agency_id,
            schoolOrganizationId: orgId || client.organization_id,
            storagePath: fileName,
            originalName: req.file.originalname || null,
            documentTitle,
            documentType,
            mimeType: req.file.mimetype || null,
            uploadedByUserId: req.user.id
          });
          try {
            const ip = req.headers['x-forwarded-for']?.toString().split(',')[0].trim() || req.ip || null;
            await PhiDocumentAuditLog.create({
              documentId: phiDoc.id,
              clientId,
              action: 'uploaded',
              actorUserId: req.user.id,
              actorLabel: req.user?.email || req.user?.name || null,
              ipAddress: ip,
              metadata: { source: archiveDescriptor ? 'ehr_transition_archive' : 'manual_upload' }
            });
          } catch {
            // best-effort logging
          }
        } catch (e) {
          if (e.code === 'ER_NO_SUCH_TABLE') {
            return res.status(503).json({ error: { message: 'PHI documents feature not available (migration not run yet).' } });
          }
          throw e;
        }

        // Best-effort: set legacy document_status flag so older UI reflects upload.
        try {
          await pool.execute(`UPDATE clients SET document_status = 'UPLOADED' WHERE id = ?`, [clientId]);
        } catch {
          // ignore
        }

        let followup=null;try{followup=await handleSchoolChartAttachment({client,document:phiDoc,user:req.user});}catch{followup={operationalFollowupPending:true};}
        res.status(201).json({ document: phiDoc,...followup });
      });
    } catch (e) {
      next(e);
    }
  }
];

export const listClientPhiDocuments = async (req, res, next) => {
  try {
    const clientId = parseInt(req.params.clientId, 10);
    if (!clientId) return res.status(400).json({ error: { message: 'clientId is required' } });

    const client = await Client.findById(clientId, { includeSensitive: true });
    if (!client) return res.status(404).json({ error: { message: 'Client not found' } });

    const schoolStaffAccessState = await resolveSchoolStaffAccessStateForClient({
      requestingUserId: req.user.id,
      requestingUserRole: req.user.role,
      client
    });
    const limitedScope = isSchoolStaffOwnDocumentScope({
      requestingUserRole: req.user.role,
      schoolStaffAccessState
    });
    const isSchoolStaff = String(req.user?.role || '').toLowerCase() === 'school_staff';
    const allowed = isSchoolStaff
      ? schoolStaffMayUsePhi(schoolStaffAccessState)
      : await userCanAccessClient({
          requestingUserId: req.user.id,
          requestingUserRole: req.user.role,
          client, supervisorRead: true,
          requireDocumentAccess: true
        });
    if (!allowed && !hasScreeningDocumentRead(req, client)) return res.status(403).json({ error: { message: 'Access denied' } });

    let docs = [];
    try {
      docs = await ClientPhiDocument.findByClientId(clientId);
    } catch (e) {
      if (e.code === 'ER_NO_SUCH_TABLE') {
        return res.json([]);
      }
      throw e;
    }

    if (isSchoolStaff) {
      docs = filterPhiDocsForSchoolStaff(docs, {
        userId: req.user?.id,
        state: schoolStaffAccessState
      });
    } else if (limitedScope) {
      docs = (docs || []).filter((doc) => Number(doc?.uploaded_by_user_id || 0) === Number(req.user?.id || 0));
    }
    // Supporting materials stay grouped beneath their clinical session. Explicit
    // recipient shares remain available through the separate family Documents API.
    docs = (docs || []).filter(doc => !['session_supporting_material','private_client_medical_history'].includes(doc.document_type));
    res.json(docs);
  } catch (e) {
    next(e);
  }
};

async function assertPhiClientAccess(req, clientId) {
  const client = await Client.findById(clientId, { includeSensitive: true });
  if (!client) {
    const err = new Error('Client not found');
    err.status = 404;
    throw err;
  }
  const schoolStaffAccessState = await resolveSchoolStaffAccessStateForClient({
    requestingUserId: req.user.id,
    requestingUserRole: req.user.role,
    client
  });
  const isSchoolStaff = String(req.user?.role || '').toLowerCase() === 'school_staff';
  const allowed = isSchoolStaff
    ? schoolStaffMayUsePhi(schoolStaffAccessState)
    : await userCanAccessClient({
      requestingUserId: req.user.id,
      requestingUserRole: req.user.role,
      client, supervisorRead: true,
      requireDocumentAccess: true
    });
  if (!allowed) {
    const err = new Error('Access denied');
    err.status = 403;
    throw err;
  }
  return { client, isSchoolStaff, schoolStaffAccessState };
}

// OCR history must observe the same document visibility as the client's Files tab.
export async function visibleChartOcrDocuments(req, clientId, {includePending=false}={}) {
  const {client,isSchoolStaff,schoolStaffAccessState} = await assertPhiClientAccess(req,clientId);
  const rows = await ClientPhiDocument.findByClientId(clientId);
  const visible = isSchoolStaff ? filterPhiDocsForSchoolStaff(rows,{userId:req.user.id,state:schoolStaffAccessState}) : rows;
  return visible.filter(doc => Number(doc.client_id) === Number(clientId) && Number(doc.agency_id) === Number(client.agency_id)
    && !doc.removed_at && !doc.quarantine_path && (!doc.scan_status || doc.scan_status === 'clean' || (includePending && doc.scan_status === 'pending'))
    && (!doc.expires_at || new Date(doc.expires_at).getTime() > Date.now())
    && !['session_supporting_material','private_client_medical_history'].includes(doc.document_type));
}

export async function checkChartUpload(req,res,next) {
  try {
    const docs=await visibleChartOcrDocuments(req,Number(req.params.clientId),{includePending:true});
    const doc=docs.find(row=>Number(row.id)===Number(req.params.docId));
    if (!isChartUpload(doc)) return res.status(404).json({error:{message:'Chart upload unavailable.'}});
    const result=doc.scan_status==='clean'?{status:'clean'}:await requestChartUploadScan(doc,req.user.id);
    return res.status(result.status==='pending'?202:200).json(result);
  } catch(error) { next(error); }
}

export const listClientChartArtifacts = async (req, res, next) => {
  try {
    const clientId = parseInt(req.params.clientId, 10);
    if (!clientId) return res.status(400).json({ error: { message: 'clientId is required' } });
    const {client,isSchoolStaff,schoolStaffAccessState}=await assertPhiClientAccess(req,clientId);
    if (isSchoolStaff && schoolStaffOwnDocumentsOnly(schoolStaffAccessState)) {
      const docs=await ClientPhiDocument.findByClientId(clientId);
      const own=filterPhiDocsForSchoolStaff(docs,{userId:req.user.id,state:schoolStaffAccessState});
      return res.json(scopedSchoolUploadArtifacts(own,client));
    }
    const payload = await assembleClientChartArtifacts({ clientId, client });
    res.json(payload);
  } catch (e) {
    if (e.status) return res.status(e.status).json({ error: { message: e.message } });
    next(e);
  }
};

export const viewClientChartArtifact = async (req, res, next) => {
  try {
    const clientId = parseInt(req.params.clientId, 10);
    const viewKey = decodeURIComponent(String(req.params.viewKey || '')).trim();
    if (!clientId) return res.status(400).json({ error: { message: 'clientId is required' } });
    if (!viewKey) return res.status(400).json({ error: { message: 'viewKey is required' } });
    const {client,isSchoolStaff,schoolStaffAccessState}=await assertPhiClientAccess(req,clientId);
    if (isSchoolStaff && schoolStaffOwnDocumentsOnly(schoolStaffAccessState) && !/^phi-\d+$/.test(viewKey)) {
      return res.status(404).json({error:{message:'Document not found'}});
    }
    const result = await renderChartArtifactView({ client, viewKey });
    if (result?.delegatePhiId) {
      req.params.docId = String(result.delegatePhiId);
      return viewPhiDocument(req, res, next);
    }
    if (result?.notFound) {
      return res.status(404).json({ error: { message: 'Document not found' } });
    }
    try {
      const ip = req.headers['x-forwarded-for']?.toString().split(',')[0].trim() || req.ip || null;
      const userAgent = req.headers['user-agent'] || null;
      await pool.execute(
        `INSERT INTO phi_access_logs (user_id, client_id, document_id, action, ip_address, user_agent)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [req.user.id, clientId, null, 'view', ip, userAgent ? String(userAgent).slice(0, 512) : null]
      );
    } catch {
      // best-effort
    }
    if (result?.html) {
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.setHeader('Content-Disposition', 'inline');
      res.setHeader('Cache-Control', 'no-store');
      return res.send(result.html);
    }
    if (result?.url) {
      return res.json({ url: result.url });
    }
    if (result?.packet) {
      return res.json({ packet: result.packet });
    }
    return res.status(404).json({ error: { message: 'Document not found' } });
  } catch (e) {
    if (e.status) return res.status(e.status).json({ error: { message: e.message } });
    next(e);
  }
};

export const listClientIntakeResponses = async (req, res, next) => {
  try {
    const clientId = parseInt(req.params.clientId, 10);
    if (!clientId) return res.status(400).json({ error: { message: 'clientId is required' } });

    const client = await Client.findById(clientId, { includeSensitive: true });
    if (!client) return res.status(404).json({ error: { message: 'Client not found' } });

    const schoolStaffAccessState = await resolveSchoolStaffAccessStateForClient({
      requestingUserId: req.user.id,
      requestingUserRole: req.user.role,
      client
    });
    const isSchoolStaff = String(req.user?.role || '').toLowerCase() === 'school_staff';
    const allowed = isSchoolStaff
      ? String(schoolStaffAccessState || '').toLowerCase() === 'roi_docs'
      : await userCanAccessClient({
          requestingUserId: req.user.id,
          requestingUserRole: req.user.role,
          client, supervisorRead: true,
          requireDocumentAccess: true
        });
    if (!allowed) return res.status(403).json({ error: { message: 'Access denied' } });

    let rows = [];
    try {
      const [result] = await pool.execute(
        `SELECT
           s.id,
           s.client_id,
           s.intake_link_id,
           s.status,
           s.signer_name,
           s.signer_email,
           s.submitted_at,
           s.created_at,
           s.updated_at,
           s.intake_data,
           s.payload_encrypted,
           s.payload_iv_b64,
           s.payload_auth_tag_b64,
           s.payload_key_id,
           l.title AS intake_link_title,
           l.form_type,
           l.scope_type
         FROM intake_submissions s
         LEFT JOIN intake_links l ON l.id = s.intake_link_id
         LEFT JOIN intake_submission_clients isc ON isc.intake_submission_id = s.id
         WHERE (s.client_id = ? OR isc.client_id = ?)
           AND (s.intake_data IS NOT NULL OR s.payload_encrypted IS NOT NULL)
         GROUP BY
           s.id, s.client_id, s.intake_link_id, s.status, s.signer_name, s.signer_email,
           s.submitted_at, s.created_at, s.updated_at, s.intake_data,
           s.payload_encrypted, s.payload_iv_b64, s.payload_auth_tag_b64, s.payload_key_id,
           l.title, l.form_type, l.scope_type
         ORDER BY COALESCE(s.submitted_at, s.updated_at, s.created_at) DESC
         LIMIT 20`,
        [clientId, clientId]
      );
      rows = result || [];
    } catch (e) {
      if (e?.code !== 'ER_NO_SUCH_TABLE') throw e;
      const [fallbackRows] = await pool.execute(
        `SELECT
           s.id,
           s.client_id,
           s.intake_link_id,
           s.status,
           s.signer_name,
           s.signer_email,
           s.submitted_at,
           s.created_at,
           s.updated_at,
           s.intake_data,
           s.payload_encrypted,
           s.payload_iv_b64,
           s.payload_auth_tag_b64,
           s.payload_key_id,
           l.title AS intake_link_title,
           l.form_type,
           l.scope_type
         FROM intake_submissions s
         LEFT JOIN intake_links l ON l.id = s.intake_link_id
         WHERE s.client_id = ?
           AND (s.intake_data IS NOT NULL OR s.payload_encrypted IS NOT NULL)
         ORDER BY COALESCE(s.submitted_at, s.updated_at, s.created_at) DESC
         LIMIT 20`,
        [clientId]
      );
      rows = fallbackRows || [];
    }
    decryptIntakeSubmissionRows(rows);

    const submissionIds = Array.from(
      new Set((rows || []).map((row) => Number(row?.id || 0)).filter((id) => Number.isFinite(id) && id > 0))
    );
    const textDocsBySubmissionId = new Map();
    if (submissionIds.length) {
      const placeholders = submissionIds.map(() => '?').join(', ');
      try {
        const [docRows] = await pool.execute(
          `SELECT
             id,
             intake_submission_id,
             document_title,
             document_type,
             storage_path,
             mime_type,
             removed_at
           FROM client_phi_documents
           WHERE client_id = ?
             AND intake_submission_id IN (${placeholders})
             AND LOWER(COALESCE(mime_type, '')) LIKE 'text/plain%'
           ORDER BY id DESC`,
          [clientId, ...submissionIds]
        );
        for (const doc of docRows || []) {
          const sid = Number(doc?.intake_submission_id || 0);
          if (!sid) continue;
          if (!textDocsBySubmissionId.has(sid)) textDocsBySubmissionId.set(sid, []);
          textDocsBySubmissionId.get(sid).push(doc);
        }
      } catch (e) {
        if (e?.code !== 'ER_NO_SUCH_TABLE') throw e;
      }
    }

    const readDocText = async (doc) => {
      if (!doc?.storage_path) return null;
      if (doc?.removed_at) return null;
      try {
        const buffer = await StorageService.readObject(doc.storage_path);
        return buffer?.toString('utf8') || null;
      } catch {
        return null;
      }
    };

    const submissions = await Promise.all((rows || []).map(async (row) => {
      let intakeData = null;
      try {
        intakeData = row?.intake_data
          ? (typeof row.intake_data === 'string' ? JSON.parse(row.intake_data) : row.intake_data)
          : null;
      } catch {
        intakeData = null;
      }

      const submissionId = Number(row?.id || 0) || null;
      const docs = submissionId ? (textDocsBySubmissionId.get(submissionId) || []) : [];
      const intakeResponsesDoc = docs.find((doc) => {
        const title = String(doc?.document_title || '').toLowerCase();
        const type = String(doc?.document_type || '').toLowerCase();
        return title.includes('intake response') || type.includes('intake response');
      }) || null;
      const clinicalSummaryDoc = docs.find((doc) => {
        const title = String(doc?.document_title || '').toLowerCase();
        const type = String(doc?.document_type || '').toLowerCase();
        return title.includes('clinical') || type.includes('clinical');
      }) || null;

      const intakeResponsesText = intakeResponsesDoc ? await readDocText(intakeResponsesDoc) : null;
      const storedClinicalSummaryText = clinicalSummaryDoc ? await readDocText(clinicalSummaryDoc) : null;
      const clinicalSummaryText = await resolveClinicalSummaryText({
        doc: clinicalSummaryDoc
          ? { ...clinicalSummaryDoc, client_id: clientId }
          : { intake_submission_id: submissionId, client_id: clientId, document_title: 'Clinical Intake Summary' },
        storedText: storedClinicalSummaryText,
        primaryClientId: row.client_id,
        intakeData,
        link: row.intake_link_id ? await IntakeLink.findById(row.intake_link_id) : null
      });

      return {
        submissionId,
        intakeLinkId: row.intake_link_id,
        status: row.status || null,
        signerName: row.signer_name || null,
        signerEmail: row.signer_email || null,
        submittedAt: row.submitted_at || null,
        createdAt: row.created_at || null,
        updatedAt: row.updated_at || null,
        intakeLink: {
          title: row.intake_link_title || null,
          formType: row.form_type || null,
          scopeType: row.scope_type || null
        },
        intakeData,
        derivedDocuments: {
          intakeResponsesText,
          clinicalSummaryText,
          intakeResponsesDocumentId: intakeResponsesDoc?.id || null,
          clinicalSummaryDocumentId: clinicalSummaryDoc?.id || null
        }
      };
    }));

    res.json({ submissions });
  } catch (e) {
    next(e);
  }
};

/**
 * Referral packet uploads create PHI rows with client_id NULL until the draft is submitted.
 * Allow view for the uploader (school staff on that org) or agency operations roles.
 */
async function canUserAccessReferralDraftPhiDocument({ doc, user }) {
  const uid = Number(user?.id || 0);
  if (!uid) return false;
  const draftId = Number(doc?.referral_draft_id ?? 0);
  if (!draftId) return false;
  const draft = await ReferralPacketDraft.findById(draftId);
  if (!draft) return false;
  if (Number(draft.phi_document_id || 0) !== Number(doc.id || 0)) return false;

  const role = String(user?.role || '').toLowerCase();
  if (role === 'super_admin') return true;

  const userAgencies = await User.getAgencies(uid);
  const agencyIds = new Set(userAgencies.map((a) => Number(a.id)));

  const schoolOrgId = Number(doc.school_organization_id || draft.organization_id || 0);
  const therapyAgencyId = Number(doc.agency_id || draft.agency_id || 0);
  const inSchool = schoolOrgId > 0 && agencyIds.has(schoolOrgId);
  const inTherapy = therapyAgencyId > 0 && agencyIds.has(therapyAgencyId);

  const uploaderId = Number(doc.uploaded_by_user_id || draft.uploaded_by_user_id || 0);
  if (uploaderId === uid && inSchool) return true;

  if (
    ['admin', 'support', 'staff', 'clinical_practice_assistant', 'provider_plus', 'supervisor'].includes(role) &&
    (inTherapy || inSchool)
  ) {
    return true;
  }

  return false;
}

export const viewPhiDocument = async (req, res, next) => {
  try {
    const docId = parseInt(req.params.docId, 10);
    if (!docId) return res.status(400).json({ error: { message: 'docId is required' } });

    let doc = null;
    try {
      doc = await ClientPhiDocument.findById(docId);
    } catch (e) {
      if (e.code === 'ER_NO_SUCH_TABLE') {
        return res.status(503).json({ error: { message: 'PHI documents feature not available (migration not run yet).' } });
      }
      throw e;
    }
    if (!doc) return res.status(404).json({ error: { message: 'PHI document not found' } });
    if (doc.document_type === 'private_client_medical_history') return res.status(403).json({error:{message:'Open private medical history from the client chart.'}});
    if (['session_supporting_material','private_client_medical_history'].includes(doc.document_type)) {
      return res.status(403).json({ error: { message: 'Open supporting materials from the clinical session, or the recipient’s shared Documents.' } });
    }
    if (doc.removed_at) {
      return res.status(410).json({ error: { message: 'Document has been removed from the system.' } });
    }

    const clientId = doc.client_id != null ? Number(doc.client_id) : 0;
    if (clientId) {
      const client = await Client.findById(clientId, { includeSensitive: true });
      if (!client) return res.status(404).json({ error: { message: 'Client not found' } });

      const schoolStaffAccessState = await resolveSchoolStaffAccessStateForClient({
        requestingUserId: req.user.id,
        requestingUserRole: req.user.role,
        client
      });
      const limitedScope = isSchoolStaffOwnDocumentScope({
        requestingUserRole: req.user.role,
        schoolStaffAccessState
      });
      const isSchoolStaff = String(req.user?.role || '').toLowerCase() === 'school_staff';
      const allowed = isSchoolStaff
        ? schoolStaffMayUsePhi(schoolStaffAccessState)
        : await userCanAccessClient({
            requestingUserId: req.user.id,
            requestingUserRole: req.user.role,
            client, supervisorRead: true,
            requireDocumentAccess: true
          });
      if (!allowed && !hasScreeningDocumentRead(req, client)) return res.status(403).json({ error: { message: 'Access denied' } });
      if (isSchoolStaff && !schoolStaffMayOpenPhiDocument(doc, {
        userId: req.user.id,
        state: schoolStaffAccessState
      })) {
        return res.status(403).json({
          error: {
            message: schoolStaffHidesReferralPackets(schoolStaffAccessState)
              ? 'ROI (Speak) does not include referral documents, including packets you uploaded.'
              : 'This ROI level only allows documents you uploaded'
          }
        });
      }
      if (!isSchoolStaff && limitedScope && Number(doc?.uploaded_by_user_id || 0) !== Number(req.user?.id || 0)) {
        return res.status(403).json({ error: { message: 'This ROI level only allows documents you uploaded' } });
      }
    } else if (doc.referral_draft_id) {
      const ok = await canUserAccessReferralDraftPhiDocument({ doc, user: req.user });
      if (!ok) return res.status(403).json({ error: { message: 'Access denied' } });
    } else {
      return res.status(404).json({ error: { message: 'Client not found' } });
    }

    // Validate the selected-child binding only after the normal private ACL.
    // An unauthorized caller must not distinguish a matching client from a guess.
    if(req.params.clientId!==undefined || req.query?.clientId!==undefined){
      const expected=Number(req.params.clientId ?? req.query.clientId);
      if(!Number.isSafeInteger(expected)||expected<1)return res.status(400).json({error:{message:'A valid client is required for this document.'}});
      if(expected!==Number(doc.client_id))return res.status(404).json({error:{message:'This document does not belong to the selected client.'}});
    }
    if (doc.scan_status === 'infected') return res.status(409).json({error:{message:'Document is unavailable pending a private file check.'}});
    if (doc.document_type === 'school_supporting_document' && doc.scan_status !== 'clean') {
      return res.status(409).json({error:{message:'This supporting document must pass its private file check before it can be opened.'}});
    }
    // Log access (best-effort)
    try {
      const ip = req.headers['x-forwarded-for']?.toString().split(',')[0].trim() || req.ip || null;
      const userAgent = req.headers['user-agent'] || null;
      await pool.execute(
        `INSERT INTO phi_access_logs (user_id, client_id, document_id, action, ip_address, user_agent)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [req.user.id, doc.client_id, doc.id, 'view', ip, userAgent ? String(userAgent).slice(0, 512) : null]
      );
    } catch {
      // ignore
    }

    const isPlainText = String(doc.mime_type || '').toLowerCase().includes('text/plain');
    const escapeHtml = (value) =>
      String(value || '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');

    if (doc.is_encrypted) {
      const encryptedBuffer = await StorageService.readObject(doc.storage_path);
      const decryptedBuffer = await DocumentEncryptionService.decryptPhiDocumentBuffer(doc, encryptedBuffer, name => StorageService.sanitizeFilename(name));

      const safeName = StorageService.sanitizeFilename(doc.original_name || `document-${doc.id}`);
      res.setHeader('Content-Type', doc.mime_type || 'application/octet-stream');
      res.setHeader('Content-Disposition', `inline; filename="${safeName}"`);
      res.setHeader('Cache-Control', 'no-store');
      try {
        const ip = req.headers['x-forwarded-for']?.toString().split(',')[0].trim() || req.ip || null;
        await PhiDocumentAuditLog.create({
          documentId: doc.id,
          clientId: doc.client_id,
          action: 'viewed',
          actorUserId: req.user.id,
          actorLabel: req.user?.email || req.user?.name || null,
          ipAddress: ip
        });
      } catch {
        // best-effort logging
      }
      if (isPlainText && isClinicalSummaryPhiDoc(doc) && doc.intake_submission_id) {
        const text = await resolveClinicalSummaryText({ doc, storedText: decryptedBuffer?.toString('utf8') || '' });
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        return res.send(`<h1>Clinical Enrollment Summary</h1><pre>${escapeHtml(text)}</pre>`);
      }
      return res.send(decryptedBuffer);
    }

    if (isPlainText) {
      const buffer = await StorageService.readObject(doc.storage_path);
      const storedText = buffer?.toString('utf8') || '';
      const text = await resolveClinicalSummaryText({ doc, storedText }) || storedText;
      const safeName = StorageService.sanitizeFilename(doc.original_name || `document-${doc.id}`);
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.setHeader('Content-Disposition', `inline; filename="${safeName}.html"`);
      res.setHeader('Cache-Control', 'no-store');
      try {
        const ip = req.headers['x-forwarded-for']?.toString().split(',')[0].trim() || req.ip || null;
        await PhiDocumentAuditLog.create({
          documentId: doc.id,
          clientId: doc.client_id,
          action: 'viewed',
          actorUserId: req.user.id,
          actorLabel: req.user?.email || req.user?.name || null,
          ipAddress: ip
        });
      } catch {
        // best-effort logging
      }
      const isClinicalSummary = String(doc.document_type || doc.document_title || '').toLowerCase().includes('clinical');
      const forceDark = String(req.query?.theme || '').toLowerCase() === 'dark';
      const lines = text.split('\n');
      const body = lines
        .map((line) => {
          const trimmed = line.trim();
          if (!trimmed) return '<div class="spacer"></div>';
          if (/^-{2,}$/.test(trimmed)) return '';
          if (!trimmed.includes(':')) {
            return `<h2>${escapeHtml(trimmed)}</h2>`;
          }
          const idx = trimmed.indexOf(':');
          const label = trimmed.slice(0, idx).trim();
          const value = trimmed.slice(idx + 1).trim();
          const copyButton = isClinicalSummary
            ? ''
            : `<button class="copy-btn" type="button" data-copy="${escapeHtml(value)}">Copy</button>`;
          return `
            <div class="row">
              ${copyButton}
              <div class="label">${escapeHtml(label)}</div>
              <div class="value">${escapeHtml(value)}</div>
            </div>
          `;
        })
        .join('');
      const copyAllButton = isClinicalSummary
        ? '<button class="copy-all" type="button" data-copy-all>Copy All</button>'
        : '';
      const html = `
            <html class="${forceDark ? 'dark' : ''}">
          <head>
            <meta charset="utf-8" />
            <meta name="color-scheme" content="${forceDark ? 'dark' : 'light dark'}" />
            <title>${escapeHtml(doc.document_title || doc.original_name || 'Document')}</title>
            <style>
              :root { color-scheme: light dark; }
              body { background: #fff; color: #111; font-family: Arial, sans-serif; margin: 24px; }
              h1 { margin-bottom: 16px; color: #1f3a60; }
              h2 { margin: 14px 0 6px; font-size: 14px; color: #1f3a60; }
              .row { display: flex; gap: 10px; margin-bottom: 6px; align-items: flex-start; }
              .label { font-weight: 700; min-width: 220px; }
              .value { flex: 1; }
              .copy-btn {
                background: #eef2f6;
                border: 1px solid #c9d2dc;
                border-radius: 6px;
                padding: 2px 8px;
                font-size: 12px;
                cursor: pointer;
              }
              .copy-btn:active { transform: translateY(1px); }
              .copy-all {
                background: #1f3a60;
                color: #fff;
                border: 1px solid #1f3a60;
                border-radius: 6px;
                padding: 6px 12px;
                font-size: 12px;
                cursor: pointer;
                margin-bottom: 12px;
              }
              .spacer { height: 8px; }
              html.dark body { background: #121418; color: #e8eaed; }
              html.dark h1, html.dark h2 { color: #c5d4ea; }
              html.dark .copy-btn { background: #1e2430; border-color: #3a4354; color: #e8eaed; }
              html.dark .copy-all { background: #3a4c6b; border-color: #3a4c6b; }
              @media (prefers-color-scheme: dark) {
                body { background: #121418; color: #e8eaed; }
                h1, h2 { color: #c5d4ea; }
                .copy-btn { background: #1e2430; border-color: #3a4354; color: #e8eaed; }
                .copy-all { background: #3a4c6b; border-color: #3a4c6b; }
              }
            </style>
          </head>
          <body>
            <h1>${escapeHtml(doc.document_title || doc.original_name || 'Document')}</h1>
            ${copyAllButton}
            ${body}
            <script>
              const copyText = async (text) => {
                if (!text) return;
                try {
                  await navigator.clipboard.writeText(text);
                } catch {
                  const textarea = document.createElement('textarea');
                  textarea.value = text;
                  textarea.style.position = 'fixed';
                  textarea.style.opacity = '0';
                  document.body.appendChild(textarea);
                  textarea.focus();
                  textarea.select();
                  document.execCommand('copy');
                  document.body.removeChild(textarea);
                }
              };
              document.querySelectorAll('[data-copy]').forEach((btn) => {
                btn.addEventListener('click', () => copyText(btn.getAttribute('data-copy')));
              });
              const copyAllBtn = document.querySelector('[data-copy-all]');
              if (copyAllBtn) {
                const rawText = ${JSON.stringify(text)};
                copyAllBtn.addEventListener('click', () => copyText(rawText.trim()));
              }
            </script>
          </body>
        </html>
      `;
      return res.send(html);
    }

    // Return a signed URL for the underlying object (do not expose via /uploads without auth)
    const url = await StorageService.getSignedUrl(doc.storage_path, 15);
    await req.auditLinkIssued?.({ documentId: doc.id, clientId: doc.client_id });
    try {
      const ip = req.headers['x-forwarded-for']?.toString().split(',')[0].trim() || req.ip || null;
      await PhiDocumentAuditLog.create({
        documentId: doc.id,
        clientId: doc.client_id,
        action: 'view_link_issued',
        actorUserId: req.user.id,
        actorLabel: req.user?.email || req.user?.name || null,
        ipAddress: ip
      });
    } catch {
      // best-effort logging
    }
    res.json({ url });
  } catch (e) {
    next(e);
  }
};

export const listClientPhiDocumentAudit = async (req, res, next) => {
  try {
    const clientId = parseInt(req.params.clientId, 10);
    if (!clientId) return res.status(400).json({ error: { message: 'clientId is required' } });

    const client = await Client.findById(clientId, { includeSensitive: true });
    if (!client) return res.status(404).json({ error: { message: 'Client not found' } });

    const schoolStaffAccessState = await resolveSchoolStaffAccessStateForClient({
      requestingUserId: req.user.id,
      requestingUserRole: req.user.role,
      client
    });
    const limitedScope = isSchoolStaffOwnDocumentScope({
      requestingUserRole: req.user.role,
      schoolStaffAccessState
    });
    const isSchoolStaff = String(req.user?.role || '').toLowerCase() === 'school_staff';
    const allowed = isSchoolStaff
      ? schoolStaffMayUsePhi(schoolStaffAccessState)
      : await userCanAccessClient({
          requestingUserId: req.user.id,
          requestingUserRole: req.user.role,
          client, supervisorRead: true,
          requireDocumentAccess: true
        });
    if (!allowed) return res.status(403).json({ error: { message: 'Access denied' } });

    let docs = [];
    try {
      docs = await ClientPhiDocument.findByClientId(clientId);
    } catch (e) {
      if (e.code === 'ER_NO_SUCH_TABLE') {
        return res.json({ documents: [] });
      }
      throw e;
    }

    let logs = [];
    try {
      logs = await PhiDocumentAuditLog.listByClientId(clientId);
    } catch (e) {
      if (e.code === 'ER_NO_SUCH_TABLE') {
        logs = [];
      } else {
        throw e;
      }
    }
    const logsByDoc = new Map();
    for (const log of logs) {
      if (!logsByDoc.has(log.document_id)) logsByDoc.set(log.document_id, []);
      logsByDoc.get(log.document_id).push(log);
    }

    const visibleDocs = isSchoolStaff
      ? filterPhiDocsForSchoolStaff(docs, { userId: req.user?.id, state: schoolStaffAccessState })
      : (limitedScope
        ? (docs || []).filter((doc) => Number(doc?.uploaded_by_user_id || 0) === Number(req.user?.id || 0))
        : (docs || []));
    const statements = visibleDocs.filter(doc=>doc.document_type!=='private_client_medical_history').map(doc => {
      const docLogs = logsByDoc.get(doc.id) || [];
      const uploaded = docLogs.find(l => l.action === 'uploaded') || null;
      const viewed = docLogs.find(l => ['viewed', 'view_link_issued'].includes(l.action)) || null;
      const downloaded = docLogs.find(l => l.action === 'downloaded') || null;
      const exported = docLogs.find(l => l.action === 'exported_to_ehr') || null;
      const removed = docLogs.find(l => l.action === 'removed') || null;
      return {
        documentId: doc.id,
        originalName: doc.original_name || null,
        documentTitle: doc.document_title || null,
        documentType: doc.document_type || null,
        uploadedAt: uploaded?.created_at || doc.uploaded_at || null,
        uploadedBy: uploaded?.actor_label || null,
        viewedAt: viewed?.created_at || null,
        viewedBy: viewed?.actor_label || null,
        downloadedAt: downloaded?.created_at || null,
        downloadedBy: downloaded?.actor_label || null,
        exportedToEhrAt: doc.exported_to_ehr_at || exported?.created_at || null,
        exportedToEhrBy: exported?.actor_label || null,
        removedAt: doc.removed_at || removed?.created_at || null,
        removedBy: removed?.actor_label || null,
        removedReason: doc.removed_reason || removed?.metadata?.reason || null
      };
    });

    res.json({ documents: statements });
  } catch (e) {
    next(e);
  }
};

export const markPhiDocumentExported = async (req, res, next) => {
  try {
    const docId = parseInt(req.params.docId, 10);
    if (!docId) return res.status(400).json({ error: { message: 'docId is required' } });

    const doc = await ClientPhiDocument.findById(docId);
    if (!doc) return res.status(404).json({ error: { message: 'PHI document not found' } });
    if (doc.document_type === 'private_client_medical_history') return res.status(403).json({error:{message:'Open private medical history from the client chart.'}});
    if (doc.removed_at) {
      return res.status(410).json({ error: { message: 'Document has been removed from the system.' } });
    }

    const client = await Client.findById(doc.client_id, { includeSensitive: true });
    if (!client) return res.status(404).json({ error: { message: 'Client not found' } });

    const allowed = await userCanAccessClient({
      requestingUserId: req.user.id,
      requestingUserRole: req.user.role,
      client,
      requireDocumentAccess: true
    });
    if (!allowed) return res.status(403).json({ error: { message: 'Access denied' } });

    const exportedAt = new Date();
    const removedReason = 'Exported to Therapy Notes';
    const updated = await ClientPhiDocument.updateLifecycleById({
      id: doc.id,
      exportedToEhrAt: exportedAt,
      exportedToEhrByUserId: req.user.id,
      removedAt: exportedAt,
      removedByUserId: req.user.id,
      removedReason
    });

    try {
      const ip = req.headers['x-forwarded-for']?.toString().split(',')[0].trim() || req.ip || null;
      await PhiDocumentAuditLog.create({
        documentId: doc.id,
        clientId: doc.client_id,
        action: 'exported_to_ehr',
        actorUserId: req.user.id,
        actorLabel: req.user?.email || req.user?.name || null,
        ipAddress: ip
      });
      await PhiDocumentAuditLog.create({
        documentId: doc.id,
        clientId: doc.client_id,
        action: 'removed',
        actorUserId: req.user.id,
        actorLabel: req.user?.email || req.user?.name || null,
        ipAddress: ip,
        metadata: { reason: removedReason }
      });
    } catch {
      // best-effort logging
    }

    try {
      await StorageService.deleteObject(doc.storage_path);
    } catch {
      // best-effort delete
    }

    res.json({ document: updated });
  } catch (e) {
    next(e);
  }
};

export const removePhiDocument = async (req, res, next) => {
  try {
    const docId = parseInt(req.params.docId, 10);
    if (!docId) return res.status(400).json({ error: { message: 'docId is required' } });

    const doc = await ClientPhiDocument.findById(docId);
    if (!doc) return res.status(404).json({ error: { message: 'PHI document not found' } });
    if (doc.document_type === 'private_client_medical_history') return res.status(403).json({error:{message:'Open private medical history from the client chart.'}});
    if (doc.removed_at) {
      return res.json({ document: doc });
    }

    const client = await Client.findById(doc.client_id, { includeSensitive: true });
    if (!client) return res.status(404).json({ error: { message: 'Client not found' } });

    const allowed = await userCanAccessClient({
      requestingUserId: req.user.id,
      requestingUserRole: req.user.role,
      client,
      requireDocumentAccess: true
    });
    if (!allowed) return res.status(403).json({ error: { message: 'Access denied' } });

    const removedAt = new Date();
    const reason = String(req.body?.reason || '').trim().slice(0, 255) || 'Shipped to Therapy Notes';
    const updated = await ClientPhiDocument.updateLifecycleById({
      id: doc.id,
      removedAt,
      removedByUserId: req.user.id,
      removedReason: reason
    });

    try {
      await StorageService.deleteObject(doc.storage_path);
    } catch {
      // best-effort delete
    }

    try {
      const ip = req.headers['x-forwarded-for']?.toString().split(',')[0].trim() || req.ip || null;
      await PhiDocumentAuditLog.create({
        documentId: doc.id,
        clientId: doc.client_id,
        action: 'removed',
        actorUserId: req.user.id,
        actorLabel: req.user?.email || req.user?.name || null,
        ipAddress: ip,
        metadata: { reason: updated.removed_reason || null }
      });
    } catch {
      // best-effort logging
    }

    res.json({ document: updated });
  } catch (e) {
    next(e);
  }
};

const ENROLLMENT_RECEIPT_TYPES = new Set(['intake packet', 'intake responses']);

function isEnrollmentReceipt(doc) {
  return ENROLLMENT_RECEIPT_TYPES.has(String(doc?.document_type || '').trim().toLowerCase());
}

export const listEnrollmentReceipts = async (req, res, next) => {
  try {
    const clientId = parseInt(req.params.clientId, 10);
    if (!clientId) return res.status(400).json({ error: { message: 'clientId is required' } });
    const client = await Client.findById(clientId, { includeSensitive: true });
    if (!client) return res.status(404).json({ error: { message: 'Client not found' } });
    const allowed = await userCanAccessClient({
      requestingUserId: req.user.id,
      requestingUserRole: req.user.role,
      client, supervisorRead: true
    });
    if (!allowed) return res.status(403).json({ error: { message: 'Access denied' } });
    const docs = await ClientPhiDocument.findByClientId(clientId);
    res.json((docs || []).filter((doc) => !doc.removed_at && isEnrollmentReceipt(doc)));
  } catch (e) {
    next(e);
  }
};

export const viewEnrollmentReceipt = async (req, res, next) => {
  try {
    const docId = parseInt(req.params.docId, 10);
    const doc = docId ? await ClientPhiDocument.findById(docId) : null;
    if (!doc || doc.removed_at || !isEnrollmentReceipt(doc)) {
      return res.status(404).json({ error: { message: 'Enrollment receipt not found' } });
    }
    return viewPhiDocument(req, res, next);
  } catch (e) {
    next(e);
  }
};
