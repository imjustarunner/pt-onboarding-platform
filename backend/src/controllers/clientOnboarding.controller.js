import ClientPhiDocument from '../models/ClientPhiDocument.model.js';
import Client from '../models/Client.model.js';
import User from '../models/User.model.js';
import {
  getClientOnboardingChecklist,
  updateClientOnboardingDocs,
  markPaperPacketSignatureReceived,
  acknowledgeRoiStaffOnboarding,
  updateOnboardingRoiExpiration,
  completeStaffOnboarding,
  listOnboardingQueue,
  listProviderOnboardingQueue,
  isAssignedProvider
} from '../services/clientOnboardingChecklist.service.js';
import { logAuditEvent } from '../services/auditEvent.service.js';
import { paperProcessingContext, paperProcessingSourceDocument, savePaperProcessingStep, completePaperProcessing, movePacketToFollowUp } from '../services/paperPacketProcessing.service.js';
import {
  claimPacketForProcessing,
  releasePacketClaim,
  findPotentialDuplicateClients,
  recordSupervisorOverride,
  getProcessingHistory
} from '../services/enrollmentPacketQueue.service.js';
import { completePaperPacketTask, listPaperPacketTasks } from '../services/paperPacketTask.service.js';
import { classifySchoolSupportingDocument, reclassifyClientDocument } from '../services/schoolDocumentClassification.service.js';

export const postSchoolDocumentClassification = async (req, res, next) => {
  try {
    if (!['super_admin','admin','support','staff'].includes(req.user?.role)) return res.status(403).json({error:{message:'Backoffice access required'}});
    const clientId = Number(req.params.id), documentId = Number(req.params.docId);
    const classification = String(req.body?.classification || '').trim();
    const allowed = ['supporting_document', 'enrollment_packet', 'client_document'];
    if (!Number.isSafeInteger(clientId) || clientId < 1 || !Number.isSafeInteger(documentId) || documentId < 1
      || !allowed.includes(classification)) return res.status(400).json({error:{message:'Choose a valid document and classification (enrollment_packet, supporting_document, or client_document).'}});
    const access = await requireClientAccess(req, clientId);
    if (!access.ok) return res.status(access.status).json({error:{message:access.message}});
    if (req.user.scopedAgencyId && Number(req.user.scopedAgencyId) !== Number(access.client.agency_id)) return res.status(403).json({error:{message:'Client not available in this agency.'}});
    const result = classification === 'supporting_document' && req.body?.allowAnyDocument !== true
      ? await classifySchoolSupportingDocument({clientId,agencyId:access.client.agency_id,documentId,actorId:Number(req.user.id)})
      : await reclassifyClientDocument({clientId,agencyId:access.client.agency_id,documentId,classification,actorId:Number(req.user.id)});
    await logAuditEvent(req,{actionType:'school_document_classified',agencyId:access.client.agency_id,targetType:'client',targetId:clientId,
      metadata:{documentId,classification,alreadyClassified:!!result.alreadyClassified}});
    return res.set('Cache-Control','no-store').json(result);
  } catch (error) { next(error); }
};

const paperProcessingHandler = action => async (req, res, next) => {
  try {
    if (!isBackoffice(req.user?.role)) return res.status(403).json({error:{message:'Backoffice access required'}});
    const clientId = Number(req.params.id), access = await requireClientAccess(req, clientId);
    if (!access.ok) return res.status(access.status).json({error:{message:access.message}});
    const actorId = Number(req.user.id);
    if (action === 'list') {
      const documents=await ClientPhiDocument.findSchoolPaperPacketsForClient(clientId);
      let tasks=[],tasksUnavailable=false;
      try { tasks=await listPaperPacketTasks({clientId,agencyId:access.client.agency_id}); }
      catch (error) {
        // A task lookup must not hide the already-authorized packet documents.
        tasksUnavailable=true;
        console.error('[paperPacket] task lookup unavailable', {clientId,code:error.code||null});
      }
      return res.set('Cache-Control','no-store').json({tasks,tasksUnavailable,documents:documents.filter(doc=>!doc.removed_at && Number(doc.client_id)===clientId && Number(doc.agency_id)===Number(access.client.agency_id)).map(doc=>({id:doc.id,original_name:doc.original_name,mime_type:doc.mime_type,scan_status:doc.scan_status,uploaded_at:doc.uploaded_at,created_at:doc.created_at}))});
    }
    if (action === 'read') return res.set('Cache-Control','no-store').json({
      ...await paperProcessingContext(clientId), canClassify: ['super_admin','admin','support','staff'].includes(req.user?.role)
    });
    if (action === 'check') {
      const { checkPaperPacketFile } = await import('../services/paperPacketScan.service.js');
      const result = await checkPaperPacketFile({clientId,documentId:Number(req.params.docId),actorId,...(req.body?.reread===true?{reread:true}:{})});
      await logAuditEvent(req,{actionType:'paper_packet_file_check',agencyId:access.client.agency_id,metadata:{clientId,documentId:Number(req.params.docId),status:result.status}});
      return res.set('Cache-Control','no-store').json(result);
    }
    if (action === 'view') {
      const doc = await paperProcessingSourceDocument(clientId, Number(req.params.docId));
      const {paperPacketBytes}=await import('../services/paperPacketBytes.service.js');
      const {buffer}=await paperPacketBytes({documentId:doc.id,clientId,schoolOrganizationId:doc.school_organization_id});
      const mime=String(doc.mime_type||doc.content_type||'application/pdf').toLowerCase();
      if(!['application/pdf','image/jpeg','image/png'].includes(mime))return res.status(415).json({error:{message:'This packet format cannot be previewed.'}});
      await logAuditEvent(req,{actionType:'paper_packet_source_viewed',agencyId:access.client.agency_id,metadata:{clientId,sourceDocumentId:doc.id}});
      res.set('Cache-Control','private, no-store');res.set('X-Content-Type-Options','nosniff');res.set('Content-Type',mime);
      return res.send(buffer);
    }
    const sendInvitations = req.body?.sendInvitations === undefined ? true : Boolean(req.body.sendInvitations);
    const state = action === 'complete'
      ? await completePaperProcessing({clientId,actorId,signaturesConfirmed:req.body?.signaturesConfirmed,staffRoiConfirmed:req.body?.staffRoiConfirmed,sendInvitations,...(req.body?.allowIncompleteAuthorization===true?{allowIncompleteAuthorization:true}:{})})
      : await savePaperProcessingStep({clientId,actorId,step:req.body?.step,data:req.body?.data});
    if (action === 'complete') await completePaperPacketTask({ clientId, state });
    await logAuditEvent(req,{actionType:action==='complete'?'paper_packet_processed':'paper_packet_processing_step',agencyId:access.client.agency_id,
      metadata:{clientId,step:action==='complete'?'review':req.body?.step,sourceDocumentId:state.documentId}});
    res.set('Cache-Control','no-store').json({state});
  } catch (error) { next(error); }
};
export const listPaperPacketDocuments = paperProcessingHandler('list');
export const getPaperProcessing = paperProcessingHandler('read');
export const viewPaperProcessingDocument = paperProcessingHandler('view');
export const checkPaperProcessingDocument = paperProcessingHandler('check');
export const putPaperProcessing = paperProcessingHandler('save');
export const postPaperProcessing = paperProcessingHandler('complete');

const isSupervisorRole = (role) => ['super_admin', 'admin', 'supervisor'].includes(String(role || '').toLowerCase());

export const claimPaperProcessing = async (req, res, next) => {
  try {
    if (!isBackoffice(req.user?.role)) return res.status(403).json({ error: { message: 'Backoffice access required' } });
    const clientId = Number(req.params.id);
    const access = await requireClientAccess(req, clientId);
    if (!access.ok) return res.status(access.status).json({ error: { message: access.message } });
    const docs = await ClientPhiDocument.findSchoolPaperPacketsForClient(clientId);
    const activeDoc = docs.find((d) => !d.removed_at && Number(d.id) === Number(req.body?.documentId))
      || docs.find((d) => !d.removed_at) || null;
    if (!activeDoc) return res.status(404).json({ error: { message: 'No active paper packet found for this client.' } });
    const result = await claimPacketForProcessing({
      clientId,
      agencyId: access.client.agency_id,
      schoolOrganizationId: access.client.organization_id,
      documentId: activeDoc.id,
      actorUserId: Number(req.user.id),
      actorRole: req.user?.role,
      expectedRecordVersion: req.body?.expectedVersion != null ? Number(req.body.expectedVersion) : null,
      forceTakeover: Boolean(req.body?.forceTakeover) && isSupervisorRole(req.user?.role)
    });
    await logAuditEvent(req, {
      actionType: 'paper_packet_claimed',
      agencyId: access.client.agency_id,
      metadata: { clientId, documentId: activeDoc.id, forceTakeover: Boolean(req.body?.forceTakeover) }
    });
    return res.set('Cache-Control', 'no-store').json(result);
  } catch (error) { next(error); }
};

export const releasePaperProcessing = async (req, res, next) => {
  try {
    if (!isBackoffice(req.user?.role)) return res.status(403).json({ error: { message: 'Backoffice access required' } });
    const clientId = Number(req.params.id);
    const access = await requireClientAccess(req, clientId);
    if (!access.ok) return res.status(access.status).json({ error: { message: access.message } });
    const session = await releasePacketClaim({
      clientId,
      agencyId: access.client.agency_id,
      documentId: req.body?.documentId || null,
      actorUserId: Number(req.user.id),
      allowSupervisorRelease: isSupervisorRole(req.user?.role)
    });
    return res.set('Cache-Control', 'no-store').json({ ok: true, session });
  } catch (error) { next(error); }
};

export const getPaperProcessingDuplicates = async (req, res, next) => {
  try {
    if (!isBackoffice(req.user?.role)) return res.status(403).json({ error: { message: 'Backoffice access required' } });
    const clientId = Number(req.params.id);
    const access = await requireClientAccess(req, clientId);
    if (!access.ok) return res.status(access.status).json({ error: { message: access.message } });
    const candidates = await findPotentialDuplicateClients({
      agencyId: access.client.agency_id,
      excludeClientId: clientId,
      firstName: req.query.firstName || '',
      lastName: req.query.lastName || '',
      dateOfBirth: req.query.dateOfBirth || '',
      schoolOrganizationId: access.client.organization_id || null
    });
    return res.set('Cache-Control', 'no-store').json({ candidates });
  } catch (error) { next(error); }
};

export const postPaperProcessingFollowUp = async (req, res, next) => {
  try {
    if (!isBackoffice(req.user?.role)) return res.status(403).json({ error: { message: 'Backoffice access required' } });
    const clientId = Number(req.params.id);
    const access = await requireClientAccess(req, clientId);
    if (!access.ok) return res.status(access.status).json({ error: { message: access.message } });
    const state = await movePacketToFollowUp({
      clientId,
      actorId: Number(req.user.id),
      documentId: req.body?.documentId || null,
      exceptions: Array.isArray(req.body?.exceptions) ? req.body.exceptions : [],
      note: req.body?.note || ''
    });
    await logAuditEvent(req, {
      actionType: 'paper_packet_moved_to_followup',
      agencyId: access.client.agency_id,
      metadata: { clientId, documentId: state.documentId, exceptionCount: (state.exceptions || []).length }
    });
    return res.set('Cache-Control', 'no-store').json({ state });
  } catch (error) { next(error); }
};

export const postPaperProcessingOverride = async (req, res, next) => {
  try {
    if (!isSupervisorRole(req.user?.role)) {
      return res.status(403).json({ error: { message: 'Supervisor or administrator permission is required for overrides.' } });
    }
    const clientId = Number(req.params.id);
    const access = await requireClientAccess(req, clientId);
    if (!access.ok) return res.status(access.status).json({ error: { message: access.message } });
    const result = await recordSupervisorOverride({
      clientId,
      agencyId: access.client.agency_id,
      documentId: Number(req.body?.documentId || 0),
      actorUserId: Number(req.user.id),
      actorRole: req.user?.role,
      overrideType: req.body?.overrideType,
      reason: req.body?.reason,
      details: req.body?.details || {}
    });
    await logAuditEvent(req, {
      actionType: 'paper_packet_supervisor_override',
      agencyId: access.client.agency_id,
      metadata: { clientId, overrideType: result.override.overrideType, documentId: Number(req.body?.documentId || 0) }
    });
    return res.set('Cache-Control', 'no-store').json(result);
  } catch (error) { next(error); }
};

export const getPaperProcessingHistory = async (req, res, next) => {
  try {
    if (!isBackoffice(req.user?.role)) return res.status(403).json({ error: { message: 'Backoffice access required' } });
    const clientId = Number(req.params.id);
    const access = await requireClientAccess(req, clientId);
    if (!access.ok) return res.status(access.status).json({ error: { message: access.message } });
    const history = await getProcessingHistory({ clientId, agencyId: access.client.agency_id });
    return res.set('Cache-Control', 'no-store').json(history);
  } catch (error) { next(error); }
};

async function requireClientAccess(req, clientId) {
  const client = await Client.findById(clientId, { includeSensitive: true });
  if (!client) return { ok: false, status: 404, message: 'Client not found' };
  const role = String(req.user?.role || '').toLowerCase();
  if (role === 'super_admin') return { ok: true, client };
  const orgs = await User.getAgencies(req.user.id);
  const ids = (orgs || []).map((o) => Number(o.id));
  if (ids.includes(Number(client.agency_id)) || ids.includes(Number(client.organization_id))) {
    return { ok: true, client };
  }
  if (['provider', 'provider_plus', 'intern'].includes(role)) {
    const assigned = await isAssignedProvider(req.user.id, clientId);
    if (assigned) return { ok: true, client };
  }
  return { ok: false, status: 403, message: 'Access denied' };
}

function isProviderRole(role) {
  return ['provider', 'provider_plus', 'intern', 'supervisor'].includes(String(role || '').toLowerCase());
}

function isBackoffice(role) {
  return ['super_admin', 'admin', 'support', 'staff', 'clinical_practice_assistant', 'provider_plus'].includes(
    String(role || '').toLowerCase()
  );
}

/**
 * GET /api/clients/:id/onboarding-checklist
 */
export const getOnboardingChecklist = async (req, res, next) => {
  try {
    const clientId = Number(req.params.id || 0);
    if (!clientId) return res.status(400).json({ error: { message: 'Invalid client id' } });
    const access = await requireClientAccess(req, clientId);
    if (!access.ok) return res.status(access.status).json({ error: { message: access.message } });
    const checklist = await getClientOnboardingChecklist(clientId);
    res.json(checklist);
  } catch (e) {
    next(e);
  }
};

/**
 * PUT /api/clients/:id/onboarding-docs
 * Deprecated: documents now use the real packet checklist via document-status.
 */
export const putOnboardingDocs = async (req, res, next) => {
  try {
    const clientId = Number(req.params.id || 0);
    if (!clientId) return res.status(400).json({ error: { message: 'Invalid client id' } });
    if (!isBackoffice(req.user?.role)) {
      return res.status(403).json({ error: { message: 'Backoffice access required' } });
    }
    const access = await requireClientAccess(req, clientId);
    if (!access.ok) return res.status(access.status).json({ error: { message: access.message } });
    const checklist = await updateClientOnboardingDocs({
      clientId,
      items: req.body?.items,
      roiExpiresAt: req.body?.roi_expires_at,
      actorUserId: req.user?.id || null
    });
    res.json(checklist);
  } catch (e) {
    next(e);
  }
};

/**
 * POST /api/clients/:id/onboarding/mark-packet-signature
 * Marks all paper-packet signature checklist items received (everything except ROI).
 */
export const postMarkPacketSignature = async (req, res, next) => {
  try {
    const clientId = Number(req.params.id || 0);
    if (!clientId) return res.status(400).json({ error: { message: 'Invalid client id' } });
    if (!isBackoffice(req.user?.role)) {
      return res.status(403).json({ error: { message: 'Backoffice access required' } });
    }
    const access = await requireClientAccess(req, clientId);
    if (!access.ok) return res.status(access.status).json({ error: { message: access.message } });
    try {
      const checklist = await markPaperPacketSignatureReceived({
        clientId,
        actorUserId: req.user?.id || null,
        packetVersionLabel: String(req.body?.packetVersionLabel || req.body?.packet_version_label || '').trim() || null
      });
      await logAuditEvent(req, {
        actionType: 'client_paper_packet_signature_received',
        agencyId: access.client.agency_id || null,
        metadata: { clientId, excludes: 'roi', packetVersionLabel: req.body?.packetVersionLabel || null }
      });
      res.json(checklist);
    } catch (err) {
      if (err?.status) return res.status(err.status).json({ error: { message: err.message } });
      throw err;
    }
  } catch (e) {
    next(e);
  }
};

/**
 * POST /api/clients/:id/onboarding/waive-new-packet
 * Admin waives the "new packet needed" flag with a written reason.
 */
export const postWaiveNewPacketFlag = async (req, res, next) => {
  try {
    const clientId = Number(req.params.id || 0);
    if (!clientId) return res.status(400).json({ error: { message: 'Invalid client id' } });
    if (!isBackoffice(req.user?.role)) {
      return res.status(403).json({ error: { message: 'Backoffice access required' } });
    }
    const access = await requireClientAccess(req, clientId);
    if (!access.ok) return res.status(access.status).json({ error: { message: access.message } });
    const reason = String(req.body?.reason || '').trim();
    if (!reason) return res.status(400).json({ error: { message: 'A reason is required.' } });
    try {
      const { waivePaperPacketNewPacketFlag } = await import('../services/paperPacketDisclosure.service.js');
      const result = await waivePaperPacketNewPacketFlag({
        clientId,
        reason,
        actorUserId: req.user?.id || null
      });
      await logAuditEvent(req, {
        actionType: 'paper_packet_new_packet_waived',
        agencyId: access.client.agency_id || null,
        metadata: { clientId, reason }
      });
      res.json(result);
    } catch (err) {
      if (err?.status) return res.status(err.status).json({ error: { message: err.message } });
      throw err;
    }
  } catch (e) {
    next(e);
  }
};

/**
 * POST /api/clients/:id/onboarding/acknowledge-roi-staff
 * Staff confirms ROI permissions were reviewed against the signed form.
 */
export const postAcknowledgeRoiStaff = async (req, res, next) => {
  try {
    const clientId = Number(req.params.id || 0);
    if (!clientId) return res.status(400).json({ error: { message: 'Invalid client id' } });
    if (!isBackoffice(req.user?.role)) {
      return res.status(403).json({ error: { message: 'Backoffice access required' } });
    }
    const access = await requireClientAccess(req, clientId);
    if (!access.ok) return res.status(access.status).json({ error: { message: access.message } });
    try {
      const checklist = await acknowledgeRoiStaffOnboarding({
        clientId,
        roiExpiresAt: req.body?.roi_expires_at,
        actorUserId: req.user?.id || null
      });
      await logAuditEvent(req, {
        actionType: 'client_roi_staff_onboarding_acknowledged',
        agencyId: access.client.agency_id || null,
        metadata: { clientId }
      });
      res.json(checklist);
    } catch (err) {
      if (err?.status) return res.status(err.status).json({ error: { message: err.message } });
      throw err;
    }
  } catch (e) {
    next(e);
  }
};

/**
 * POST /api/clients/:id/onboarding/complete-staff
 */
export const postCompleteStaffOnboarding = async (req, res, next) => {
  try {
    const clientId = Number(req.params.id || 0);
    if (!clientId) return res.status(400).json({ error: { message: 'Invalid client id' } });
    if (!isBackoffice(req.user?.role)) {
      return res.status(403).json({ error: { message: 'Backoffice access required' } });
    }
    const access = await requireClientAccess(req, clientId);
    if (!access.ok) return res.status(access.status).json({ error: { message: access.message } });
    try {
      const checklist = await completeStaffOnboarding({
        clientId,
        actorUserId: req.user?.id || null
      });
      await logAuditEvent(req, {
        actionType: 'client_staff_onboarding_completed',
        agencyId: access.client.agency_id || null,
        metadata: { clientId, phase: checklist.phase }
      });
      res.json({ ok: true, checklist });
    } catch (err) {
      if (err?.status) return res.status(err.status).json({ error: { message: err.message } });
      throw err;
    }
  } catch (e) {
    next(e);
  }
};

/**
 * PUT /api/clients/:id/onboarding/roi-expiration
 */
export const putOnboardingRoiExpiration = async (req, res, next) => {
  try {
    const clientId = Number(req.params.id || 0);
    if (!clientId) return res.status(400).json({ error: { message: 'Invalid client id' } });
    if (!isBackoffice(req.user?.role)) {
      return res.status(403).json({ error: { message: 'Backoffice access required' } });
    }
    const access = await requireClientAccess(req, clientId);
    if (!access.ok) return res.status(access.status).json({ error: { message: access.message } });
    try {
      const checklist = await updateOnboardingRoiExpiration({
        clientId,
        roiExpiresAt: req.body?.roi_expires_at,
        actorUserId: req.user?.id || null
      });
      await logAuditEvent(req, {
        actionType: 'client_onboarding_roi_expiration_updated',
        agencyId: access.client.agency_id || null,
        metadata: {
          clientId,
          roiExpiresAt: req.body?.roi_expires_at || null,
          roiEffectiveDate: req.body?.roi_effective_date || null,
          roiTermMonths: req.body?.roi_term_months ?? null
        }
      });
      res.json(checklist);
    } catch (err) {
      if (err?.status) return res.status(err.status).json({ error: { message: err.message } });
      throw err;
    }
  } catch (e) {
    next(e);
  }
};

/**
 * GET /api/clients/provider-onboarding-queue?agencyId=
 */
export const getProviderOnboardingQueue = async (req, res, next) => {
  try {
    if (!isProviderRole(req.user?.role) && !isBackoffice(req.user?.role)) {
      return res.status(403).json({ error: { message: 'Provider access required' } });
    }
    const agencyId = Number(req.query.agencyId || req.user?.agency_id || 0);
    if (!agencyId) return res.status(400).json({ error: { message: 'agencyId is required' } });
    const providerUserId = Number(req.query.providerUserId || req.user?.id || 0);
    if (!providerUserId) return res.status(400).json({ error: { message: 'providerUserId is required' } });
    const role = String(req.user?.role || '').toLowerCase();
    if (isProviderRole(role) && Number(req.user?.id) !== providerUserId) {
      return res.status(403).json({ error: { message: 'Access denied' } });
    }
    if (!isProviderRole(role) && role !== 'super_admin') {
      const orgs = await User.getAgencies(req.user.id);
      if (!(orgs || []).some((o) => Number(o.id) === agencyId)) {
        return res.status(403).json({ error: { message: 'Access denied' } });
      }
    }
    const rows = await listProviderOnboardingQueue({
      agencyId,
      providerUserId,
      limit: Number(req.query.limit) || 100
    });
    res.json({ agency_id: agencyId, provider_user_id: providerUserId, clients: rows });
  } catch (e) {
    next(e);
  }
};

/**
 * GET /api/clients/onboarding-queue?agencyId=&scope=school|office|all
 */
export const getOnboardingQueue = async (req, res, next) => {
  try {
    if (!isBackoffice(req.user?.role)) {
      return res.status(403).json({ error: { message: 'Backoffice access required' } });
    }
    const agencyId = Number(req.query.agencyId || req.user?.agency_id || 0);
    if (!agencyId) return res.status(400).json({ error: { message: 'agencyId is required' } });
    const role = String(req.user?.role || '').toLowerCase();
    if (role !== 'super_admin') {
      const orgs = await User.getAgencies(req.user.id);
      if (!(orgs || []).some((o) => Number(o.id) === agencyId)) {
        return res.status(403).json({ error: { message: 'Access denied' } });
      }
    }
    const scope = String(req.query.scope || 'all').toLowerCase();
    const rows = await listOnboardingQueue({ agencyId, scope, limit: Number(req.query.limit) || 2000 });
    res.json({ agency_id: agencyId, scope, clients: rows });
  } catch (e) {
    next(e);
  }
};
