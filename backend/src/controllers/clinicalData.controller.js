import { documentedServiceLocation } from '../../../frontend/src/utils/clinicalEncounterRequirements.js';
import { withBookedServiceLocation } from '../services/bookedClinicalLocation.service.js';
import {clinicalNoteDiagnosisCodes} from '../services/clinicalNoteDiagnosisSnapshot.js';
import {loadCurrentClinicalDiagnoses} from '../services/currentClinicalDiagnoses.service.js';
import { requireClientServiceKind } from '../services/clientServiceContext.service.js';
import { parseUtcDate } from '../utils/officeEventDateTime.util.js';
import clinicalAppointmentAlerts from '../services/clinicalAppointmentAlerts.service.js';
import ClinicalNoteDraft from '../models/ClinicalNoteDraft.model.js';
import { isQuickCopyDraft } from '../utils/therapyNotesQuickGenerator.js';
import { fullProgressNoteRequiresSession, assertActualProgressSessionSnapshot, progressNoteServiceDate, requireActualProgressSession } from '../services/clinicalProgressSessionGate.service.js';
import { withClinicalSigningToken } from '../services/clinicalNoteSigningToken.service.js';
import { hasSchedulingBillingAccess, schedulingResponseForUser } from '../services/schedulingBillingAccess.service.js';
import { validationResult } from 'express-validator';
import AdminAuditLog from '../models/AdminAuditLog.model.js';
import User from '../models/User.model.js';
import { logClientAccess } from '../services/clientAccessLog.service.js';
import ClinicalRecordRef from '../models/ClinicalRecordRef.model.js';
import ClinicalSession from '../models/clinical/ClinicalSession.model.js';
import ClinicalNote from '../models/clinical/ClinicalNote.model.js';
import ClinicalClaim from '../models/clinical/ClinicalClaim.model.js';
import ClinicalDocument from '../models/clinical/ClinicalDocument.model.js';
import ClinicalEligibilityService from '../services/clinicalEligibility.service.js';
import SupervisorAssignment from '../models/SupervisorAssignment.model.js';
import pool from '../config/database.js';
import { maybeEncryptNotePayload } from '../services/clinicalNoteCrypto.service.js';
import { protectNarrivaPreflightMetadata } from '../services/narrivaRiskAssessment.service.js';
import {
  attachDiagnosisToClinicalNote
} from '../services/clinicalDiagnosisAttach.service.js';
import {
  evaluateNoteContentReview,
  shouldSkipSupervisorCosign,
  isReviewOnlyNoteType
} from '../services/clinicalNoteContentReview.service.js';
import { markQuestionnairesAttached } from '../services/noteAidQuestionnaireContext.service.js';
import { assertNoPendingClinicalServiceChange } from '../utils/clinicalServiceChangePolicy.js';
import clinicalDatabase from '../config/clinicalDatabase.js';

const BACKOFFICE_ROLES = new Set(['admin', 'super_admin', 'support']);
const CLINICAL_DB_HINT = 'Clinical database schema missing. Run database/clinical_migrations/001_create_clinical_data_plane.sql (and 002_medical_billing_foundations.sql for billing).';
const MAIN_DB_HINT = 'Main database clinical references missing. Run database/migrations/443_create_clinical_record_refs.sql';

function isBackoffice(role) {
  return BACKOFFICE_ROLES.has(String(role || '').toLowerCase());
}

function parseIntValue(v) {
  const n = Number(v);
  return Number.isInteger(n) && n > 0 ? n : null;
}

function handleSchemaError(error, res) {
  const code = error?.code || error?.errno;
  const msg = String(error?.sqlMessage || error?.message || '');
  if (code === 'ER_NO_SUCH_TABLE' || msg.includes('ER_NO_SUCH_TABLE')) {
    if (msg.includes('clinical_')) {
      res.status(500).json({ error: { message: CLINICAL_DB_HINT } });
      return true;
    }
    if (msg.includes('clinical_record_refs')) {
      res.status(500).json({ error: { message: MAIN_DB_HINT } });
      return true;
    }
  }
  return false;
}

async function resolveAuditAgencyId({ targetUserId, actorUserId, explicitAgencyId = null }) {
  if (explicitAgencyId) return explicitAgencyId;
  if (targetUserId) {
    const targetAgencies = await User.getAgencies(targetUserId);
    const targetAgencyId = targetAgencies?.[0]?.id ? Number(targetAgencies[0].id) : null;
    if (targetAgencyId) return targetAgencyId;
  }
  if (actorUserId) {
    const actorAgencies = await User.getAgencies(actorUserId);
    const actorAgencyId = actorAgencies?.[0]?.id ? Number(actorAgencies[0].id) : null;
    return actorAgencyId || null;
  }
  return null;
}

async function logAudit(req, {
  actionType,
  targetUserId,
  agencyId,
  clinicalSessionId,
  recordType,
  recordId,
  metadata = {}
}) {
  try {
    const auditAgencyId = await resolveAuditAgencyId({
      targetUserId,
      actorUserId: req.user?.id || null,
      explicitAgencyId: agencyId
    });
    if (!auditAgencyId) return;
    await AdminAuditLog.logAction({
      actionType,
      actorUserId: req.user?.id || null,
      targetUserId: targetUserId || null,
      agencyId: auditAgencyId,
      metadata: {
        clinicalSessionId,
        recordType,
        recordId,
        ...metadata
      }
    });
  } catch (err) {
    console.error('[clinicalData] Audit log failed:', err?.message || err);
  }
}

function modelByType(recordType) {
  const t = String(recordType || '').toLowerCase();
  if (t === 'note') return ClinicalNote;
  if (t === 'claim') return ClinicalClaim;
  if (t === 'document') return ClinicalDocument;
  return null;
}

export const bootstrapClinicalSession = async (req, res, next) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ error: { message: 'Validation failed', details: errors.array() } });
    }

    const agencyId = parseIntValue(req.body?.agencyId);
    const clientId = parseIntValue(req.body?.clientId);
    const officeEventId = parseIntValue(req.body?.officeEventId);
    const noteOnly = ['1', 'true', true, 1].includes(req.body?.noteOnly)
      || ['1', 'true', true, 1].includes(req.body?.note_only);
    const serviceDate = req.body?.serviceDate || req.body?.dateOfService
      ? String(req.body.serviceDate || req.body.dateOfService).slice(0, 10)
      : null;
    const serviceCode = req.body?.serviceCode ? String(req.body.serviceCode).trim().toUpperCase() : null;

    if (!agencyId || !clientId) {
      return res.status(400).json({ error: { message: 'agencyId and clientId are required' } });
    }
    if (!officeEventId && !noteOnly) {
      return res.status(400).json({ error: { message: 'officeEventId is required unless noteOnly is true' } });
    }

    await ClinicalEligibilityService.ensureAgencyAccess({ requireClinicalService: true, reqUser: req.user, agencyId });
    await ClinicalEligibilityService.assertAgencyHasClinicalOrg(agencyId);

    if (noteOnly && !officeEventId) {
      const toolId=req.body?.toolId || req.body?.metadata?.toolId;
      if(fullProgressNoteRequiresSession({toolId,serviceCode,noteKind:req.body?.noteType || (!toolId && !serviceCode ? 'progress' : '')})) {
        await requireActualProgressSession({agencyId,clientId,providerUserId:req.user.id});
      }
      await requireClientServiceKind({agencyId, clientIds:[clientId], providerId:req.user.id, serviceKind:'counseling'});
      const { ensureNoteOnlyClinicalRecord } = await import('../services/billingEncounterClinical.service.js');
      const titleBits = [
        String(req.body?.noteType || 'PROGRESS_NOTE').replace(/_/g, ' '),
        serviceCode ? `(${serviceCode})` : null,
        serviceDate || null
      ].filter(Boolean);
      const ensured = await ensureNoteOnlyClinicalRecord({
        agencyId,
        clientId,
        providerUserId: req.user.id,
        serviceDate,
        title: titleBits.join(' ').slice(0, 200) || 'Clinical note',
        actingUserId: req.user.id,
        createStubNote: false
      });
      const sessionId = Number(ensured?.clinicalSessionId || 0);
      if (!sessionId) {
        return res.status(500).json({ error: { message: 'Could not create note-only clinical session' } });
      }
      // Tag session for Documentation Hub eligibility without calendar attachment.
      try {
        const clinicalPool = (await import('../config/clinicalDatabase.js')).default;
        await clinicalPool.execute(
          `UPDATE clinical_sessions
           SET service_code = COALESCE(?, service_code),
               metadata_json = JSON_SET(
                 COALESCE(metadata_json, JSON_OBJECT()),
                 '$.source', 'note_aid_note_only',
                 '$.missingCalendarAttachment', true,
                 '$.serviceDate', CAST(? AS JSON)
               )
           WHERE id = ?`,
          [serviceCode, serviceDate ? JSON.stringify(serviceDate) : 'null', sessionId]
        );
      } catch {
        // best-effort metadata stamp
      }
      const session = await ClinicalSession.findById(sessionId);
      return res.json({ ok: true, session, noteOnly: true });
    }

    const { event } = await ClinicalEligibilityService.assertBookedClinicalSession({ agencyId, clientId, officeEventId });

    const session = await ClinicalSession.upsert({
      agencyId,
      clientId,
      officeEventId,
      providerUserId: parseIntValue(event.booked_provider_id) || parseIntValue(event.assigned_provider_id) || null,
      sourceTimezone: String(req.body?.sourceTimezone || 'America/New_York'),
      scheduledStartAt: event.start_at || null,
      scheduledEndAt: event.end_at || null,
      metadataJson: req.body?.metadata || null,
      createdByUserId: req.user.id
    });

    await logAudit(req, {
      actionType: 'clinical_session_started',
      targetUserId: session.provider_user_id || null,
      agencyId,
      clinicalSessionId: session.id,
      recordType: 'session',
      recordId: session.id,
      metadata: { clientId, officeEventId }
    });

    const addonServiceCodes = (() => {
      const raw = event?.addon_service_codes_json;
      if (Array.isArray(raw)) {
        return raw.map((c) => String(c || '').trim().toUpperCase()).filter(Boolean);
      }
      if (typeof raw === 'string' && raw.trim()) {
        try {
          const parsed = JSON.parse(raw);
          return Array.isArray(parsed)
            ? parsed.map((c) => String(c || '').trim().toUpperCase()).filter(Boolean)
            : [];
        } catch {
          return [];
        }
      }
      return [];
    })();

    res.json({
      ok: true,
      session,
      addonServiceCodes,
      serviceCode: event?.service_code ? String(event.service_code).toUpperCase() : null
    });
  } catch (error) {
    if (handleSchemaError(error, res)) return;
    next(error);
  }
};

export const listSessionArtifacts = async (req, res, next) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ error: { message: 'Validation failed', details: errors.array() } });
    }
    const sessionId = parseIntValue(req.params.sessionId);
    const includeDeleted = String(req.query?.includeDeleted || '').toLowerCase() === 'true' && isBackoffice(req.user?.role);
    if (!sessionId) return res.status(400).json({ error: { message: 'Invalid sessionId' } });
    const session = await ClinicalSession.findById(sessionId);
    if (!session) return res.status(404).json({ error: { message: 'Clinical session not found' } });
    await ClinicalEligibilityService.ensureAgencyAccess({ requireClinicalService: true, reqUser: req.user, agencyId: session.agency_id });
    await ClinicalEligibilityService.assertAgencyHasClinicalOrg(session.agency_id);

    const billingAccess = await hasSchedulingBillingAccess(req.user, session.agency_id);
    const [notes, claims, documents, refs] = await Promise.all([
      ClinicalNote.listBySession({ clinicalSessionId: session.id, includeDeleted }),
      billingAccess ? ClinicalClaim.listBySession({ clinicalSessionId: session.id, includeDeleted }) : [],
      ClinicalDocument.listBySession({ clinicalSessionId: session.id, includeDeleted }),
      ClinicalRecordRef.listForSession({
        agencyId: session.agency_id,
        clientId: session.client_id,
        officeEventId: session.office_event_id
      })
    ]);

    logClientAccess(req, session.client_id, 'clinical_artifacts_viewed').catch(() => {});

    res.json(await schedulingResponseForUser(req.user, session.agency_id, {
      ok: true,
      session,
      artifacts: { notes, claims, documents },
      refs: billingAccess ? refs : refs.filter(ref => String(ref.record_type || ref.recordType || '').toLowerCase() !== 'claim')
    }));
  } catch (error) {
    if (handleSchemaError(error, res)) return;
    next(error);
  }
};

export const createSessionNote = async (req, res, next) => {
  let attachDb = null;
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ error: { message: 'Validation failed', details: errors.array() } });
    }
    const sessionId = parseIntValue(req.params.sessionId);
    const session = await ClinicalSession.findById(sessionId);
    if (!session) return res.status(404).json({ error: { message: 'Clinical session not found' } });
    await ClinicalEligibilityService.ensureAgencyAccess({ requireClinicalService: true, reqUser: req.user, agencyId: session.agency_id });
    await ClinicalEligibilityService.assertAgencyHasClinicalOrg(session.agency_id);
    await ClinicalEligibilityService.assertSessionNoteEligible(session);
    assertNoPendingClinicalServiceChange(session);
    await clinicalAppointmentAlerts.assertReviewed(req.user,{agencyId:session.agency_id,clientId:session.client_id,clinicalSessionId:session.id});

    const title = String(req.body?.title || '').trim();
    if (!title) return res.status(400).json({ error: { message: 'title is required' } });
    const notePayloadRaw =
      req.body?.notePayload !== undefined && req.body?.notePayload !== null
        ? String(req.body.notePayload)
        : null;
    const notePayload = notePayloadRaw != null ? maybeEncryptNotePayload(notePayloadRaw) : null;
    const noteTypeRaw = req.body?.noteType ? String(req.body.noteType).trim() : null;
    let metadata = {
      ...(req.body?.metadata && typeof req.body.metadata === 'object' ? req.body.metadata : {}),
      noteType: noteTypeRaw,
      templateVersion: req.body?.templateVersion ? String(req.body.templateVersion).trim() : null,
      serviceCode: req.body?.serviceCode ? String(req.body.serviceCode).trim().toUpperCase() : null,
      modifiers: Array.isArray(req.body?.modifiers)
        ? req.body.modifiers.map((m) => String(m || '').trim().toUpperCase()).filter(Boolean)
        : [],
      officeEventId: parseIntValue(req.body?.officeEventId) || session.office_event_id || null,
      source: req.body?.source ? String(req.body.source).trim() : null,
      payloadEncrypted: !!(notePayload && notePayload !== notePayloadRaw)
    };

    const aiGenerated = !!(
      metadata.aiGenerated === true
      || (metadata.generatedBy === 'clinical_note_generator' && metadata.manualSections !== true)
    );
    const reviewOnly = isReviewOnlyNoteType(noteTypeRaw) || metadata.documentationFlow === 'review';
    const contentReview = evaluateNoteContentReview({
      notePayload: notePayloadRaw || '',
      noteType: noteTypeRaw || '',
      toolId: metadata.toolId || '',
      // Documentation Hub writers auto-pass content checklist; manual writers are checked.
      aiGenerated
    });
    metadata.contentReview = contentReview;
    if (reviewOnly) {
      metadata.skipSupervisorCosign = true;
      metadata.requiresSupervisorCosign = false;
      metadata.documentationFlow = 'review';
    }

    const draftIdMeta = parseIntValue(metadata.draftId);
    const sourceDraft=draftIdMeta?await ClinicalNoteDraft.findByIdForUser({ draftId: draftIdMeta, userId: req.user.id }):null;
    if (metadata.quickCopyOnly === true || isQuickCopyDraft(sourceDraft)) {
      throw Object.assign(new Error('Therapy Notes generator notes stay separate from clinical signing. Review and copy their sections into your documentation system.'), { status: 409 });
    }
    // Service changes lock this same encounter row. Keep the current context,
    // draft lookup and note write together so a pending saga cannot slip in.
    attachDb = await clinicalDatabase.getConnection();
    await attachDb.beginTransaction();
    const [[currentSession]] = await attachDb.execute(
      'SELECT * FROM clinical_sessions WHERE id=? FOR UPDATE', [session.id]
    );
    if (!currentSession
      || Number(currentSession.agency_id) !== Number(session.agency_id)
      || Number(currentSession.client_id) !== Number(session.client_id)
      || Number(currentSession.provider_user_id || 0) !== Number(session.provider_user_id || 0)) {
      throw Object.assign(new Error('The appointment client, provider or workspace changed. Reopen the actual session before attaching this note.'), { status: 409 });
    }
    if (parseUtcDate(currentSession.scheduled_start_at)?.getTime() > Date.now()) throw Object.assign(new Error('This session has not started. Return after its scheduled start to document it.'), {status:409});
    assertNoPendingClinicalServiceChange(currentSession);
    const selectedService = String(metadata.serviceCode || session.service_code || '').trim().toUpperCase();
    if (selectedService && String(currentSession.service_code || '').trim().toUpperCase() !== selectedService) {
      throw Object.assign(new Error('The session service changed. Reload the appointment and regenerate or review the note for its current service before attaching.'), { status: 409, code: 'CLINICAL_SERVICE_CHANGED' });
    }
    Object.assign(session, currentSession);
    let coveredRenderer=null;
    if (req.body?.documentForRenderer === true) {
      const fields=['documentForRenderer','agencyId','title','noteType','notePayload'];
      if (Object.keys(req.body).some(key=>!fields.includes(key)) || Number(req.body.agencyId)!==Number(currentSession.agency_id)) {
        throw Object.assign(new Error('Use the manual covering note for this encounter and practice.'),{status:400});
      }
      if (draftIdMeta || !notePayloadRaw?.trim() || noteTypeRaw !== 'PROGRESS_NOTE') throw Object.assign(new Error('Start a new clinical progress note from its actual encounter.'),{status:400});
      const {coveringNoteAuthority}=await import('../services/coveringNoteAttestation.service.js');
      const authority=await coveringNoteAuthority(req.user,{agency_id:session.agency_id,client_id:session.client_id,clinical_session_id:session.id,created_by_user_id:req.user.id},currentSession);
      const [[existing]]=await attachDb.execute('SELECT id FROM clinical_notes WHERE clinical_session_id=? AND agency_id=? AND client_id=? AND is_deleted=0 LIMIT 1',[session.id,session.agency_id,session.client_id]);
      const [[draft]]=await pool.execute('SELECT id FROM clinical_note_drafts WHERE clinical_session_id=? AND agency_id=? AND client_id=? AND user_id=? AND archived_at IS NULL LIMIT 1',[session.id,session.agency_id,session.client_id,authority.renderingUserId]);
      if (existing || draft) throw Object.assign(new Error('Documentation already exists for this encounter. Reopen the session to review it.'),{status:409});
      coveredRenderer=authority.renderingUserId;
    }
    const protectPreflight=async()=>{
      if(sourceDraft && (Number(sourceDraft.agency_id)!==Number(session.agency_id) || Number(sourceDraft.client_id)!==Number(session.client_id)
        || sourceDraft.clinical_session_id && Number(sourceDraft.clinical_session_id)!==Number(session.id))) {
        throw Object.assign(new Error('The saved draft belongs to a different client or session. Open its original appointment.'),{status:409});
      }
      if (fullProgressNoteRequiresSession({ toolId: metadata.toolId, serviceCode: selectedService, noteKind: noteTypeRaw })) {
        assertActualProgressSessionSnapshot(currentSession, { providerUserId: coveredRenderer || req.user.id });
        metadata.dateOfService = progressNoteServiceDate(currentSession, metadata, sourceDraft?.date_of_service);
      }
      if (selectedService && !reviewOnly && !metadata.nonBillable) {
        const booked = await withBookedServiceLocation(currentSession, metadata);
        const location = documentedServiceLocation(metadata, booked);
        if (location.locationLabel) metadata.structuredChart = { ...metadata.structuredChart,
          locationLabel: location.locationLabel, placeOfService: location.placeOfService || null };
      }
      metadata=await protectNarrivaPreflightMetadata({metadata,draft:sourceDraft,session,authorUserId:req.user.id,notePayload:notePayloadRaw});
      clinicalNoteDiagnosisCodes({metadata_json:metadata});
    };
    let note = null;
    if (draftIdMeta) {
      note = await ClinicalNote.findByDraftId({
        clientId: session.client_id,
        draftId: draftIdMeta
      }, { executor: attachDb, forUpdate: true });
      if (note) {
        if (Number(note.created_by_user_id) !== Number(req.user.id) || Number(note.agency_id) !== Number(session.agency_id)) {
          throw Object.assign(new Error('This note belongs to another author or agency.'), { status: 403 });
        }
        if (Number(note.clinical_session_id) !== Number(session.id)) {
          throw Object.assign(new Error('This draft is already attached to a different encounter. Open its original appointment.'), { status: 409 });
        }
        // Signature retries must never replace the payload of an already signed note.
        if (note.provider_signed_at || note.content_review_source === 'provider_review') {
          await attachDb.commit();
          attachDb.release();
          attachDb = null;
          return res.json({ ok: true, note });
        }
        await protectPreflight();
        note = await ClinicalNote.updatePayload({
          noteId: note.id,
          title,
          notePayload,
          metadataJson: { ...metadata, draftId: draftIdMeta }
        }, { executor: attachDb });
      }
    }
    if (!note) {
      await protectPreflight();
      note = await ClinicalNote.create({
        clinicalSessionId: session.id,
        agencyId: session.agency_id,
        clientId: session.client_id,
        title,
        notePayload,
        metadataJson: metadata,
        createdByUserId: req.user.id
      }, { executor: attachDb });
      if (coveredRenderer) {
        await attachDb.execute('UPDATE clinical_notes SET covering_rendered_by_user_id=? WHERE id=? AND agency_id=? AND provider_signed_at IS NULL',[coveredRenderer,note.id,session.agency_id]);
        note.covering_rendered_by_user_id=coveredRenderer;
      }
    }

    await attachDb.commit();
    attachDb.release();
    attachDb = null;

    const qInstruments = Array.isArray(metadata.questionnaireInstruments)
      ? metadata.questionnaireInstruments
      : [];
    if (qInstruments.length && note?.id && session.client_id) {
      try {
        await markQuestionnairesAttached({
          agencyId: session.agency_id,
          clientId: session.client_id,
          clinicalNoteId: note.id,
          instruments: qInstruments,
          sourceRef: metadata.draftId ? `draft:${metadata.draftId}` : null,
          actorUserId: req.user?.id || null
        });
      } catch (qErr) {
        console.warn('[createSessionNote] questionnaire attach failed', qErr?.message || qErr);
      }
    }

    // Persist review + non-billable flags (columns added in migration 1356).
    try {
      const clinicalPool = (await import('../config/clinicalDatabase.js')).default;
      const skipCosign = shouldSkipSupervisorCosign({ noteType: noteTypeRaw, metadata });
      const sets = [
        'content_review_status = ?',
        'content_review_source = ?',
        'content_review_json = ?'
      ];
      const vals = [
        contentReview.status,
        contentReview.source,
        JSON.stringify(contentReview)
      ];
      if (reviewOnly || skipCosign) {
        sets.push('is_billable = 0');
      }
      if (noteTypeRaw) {
        sets.push('note_type = ?');
        vals.push(String(noteTypeRaw).slice(0, 64));
      }
      vals.push(note.id);
      await clinicalPool.execute(
        `UPDATE clinical_notes SET ${sets.join(', ')}, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
        vals
      );
      note = await ClinicalNote.findById(note.id);
    } catch (reviewColErr) {
      // Column may not exist until migration runs — metadata still holds review.
      if (!String(reviewColErr?.message || '').includes('Unknown column')) {
        console.warn('[createSessionNote] content review column update failed:', reviewColErr?.message || reviewColErr);
      }
    }

    // Attach primary diagnosis + justification snapshot when available (intake chart spine).
    try {
      // Match the actual frozen primary, never a stale chart primary or an unscoped ID.
      const frozenCodes = clinicalNoteDiagnosisCodes({metadata_json:metadata});
      const structured = metadata.structuredChart || {};
      const frozenRows = structured.diagnoses?.length ? structured.diagnoses : structured.intakeDiagnoses || [];
      const primaryRow = frozenRows.find(row => String(row.icd10_code || row.icd10Code || row.code || '').toUpperCase() === frozenCodes[0]);
      let primaryDiagnosisId = parseIntValue(req.body?.primaryDiagnosisId || primaryRow?.id);
      let diagnosticJustification = String(primaryRow?.justification || req.body?.diagnosticJustification || '').trim() || null;
      if (primaryDiagnosisId) {
        const [[linked]] = await clinicalDatabase.execute('SELECT id,icd10_code,justification FROM clinical_diagnoses WHERE id=? AND agency_id=? AND client_id=?',[primaryDiagnosisId,session.agency_id,session.client_id]);
        if (!linked || frozenCodes.length && String(linked.icd10_code).toUpperCase() !== frozenCodes[0]) primaryDiagnosisId = null;
        else if (!diagnosticJustification) diagnosticJustification = linked.justification;
      }
      if (!primaryDiagnosisId && !frozenCodes.length) {
        const current = await loadCurrentClinicalDiagnoses({agencyId:session.agency_id,clientId:session.client_id});
        const primary = current.diagnoses[0];
        primaryDiagnosisId = primary?.id || null;
        diagnosticJustification ||= primary?.justification || null;
      }
      if (primaryDiagnosisId && note?.id) {
        await attachDiagnosisToClinicalNote({
          noteId: note.id,
          primaryDiagnosisId,
          diagnosticJustification
        });
      } else if (!primaryDiagnosisId) {
        // Session-linked progress notes should carry primary dx once intake has promoted it.
        console.warn(
          `[clinicalData] Session note ${note?.id} saved without primary diagnosis for client ${session.client_id}`
        );
      }
    } catch (e) {
      console.warn('[clinicalData] Failed to attach diagnosis to note:', e?.message);
    }

    if (session.office_event_id) {
      await ClinicalRecordRef.upsert({
        agencyId: session.agency_id,
        clientId: session.client_id,
        officeEventId: session.office_event_id,
        clinicalSessionId: session.id,
        recordType: 'note',
        clinicalRecordId: note.id
      });
    }

    await logAudit(req, {
      actionType: 'clinical_note_created',
      targetUserId: session.provider_user_id || null,
      agencyId: session.agency_id,
      clinicalSessionId: session.id,
      recordType: 'note',
      recordId: note.id,
      metadata: { clientId: session.client_id, officeEventId: session.office_event_id, title: note.title || null }
    });

    // Pending cosign only when a different person is the clinical supervisor,
    // and only for notes that still require supervisor signature (not review-only / autosign).
    const providerUserId = session.provider_user_id || req.user.id;
    const skipCosign = shouldSkipSupervisorCosign({ noteType: noteTypeRaw, metadata });
    if (!skipCosign) {
      const supervisors = await SupervisorAssignment.findBySupervisee(providerUserId, session.agency_id);
      const primarySupervisor = SupervisorAssignment.pickClinicalCosignSupervisor(
        supervisors,
        providerUserId
      );
      if (primarySupervisor) {
        try {
          await pool.execute(
            `INSERT INTO clinical_note_signoffs (agency_id, clinical_note_id, provider_user_id, supervisor_user_id, provider_signed_at, status)
             VALUES (?, ?, ?, ?, NULL, 'awaiting_provider')`,
            [session.agency_id, note.id, providerUserId, primarySupervisor.supervisor_id]
          );
        } catch (e) {
          if (e?.code !== 'ER_DUP_ENTRY') console.error('[clinicalData] Signoff create failed:', e?.message);
        }
      }
    }

    try {
      const { completeSessionNoteTasksForSession } = await import(
        '../services/sessionDocumentationTask.service.js'
      );
      await completeSessionNoteTasksForSession({
        officeEventId: session.office_event_id || metadata.officeEventId || null,
        clinicalSessionId: session.id,
        clientId: session.client_id
      });
    } catch (bridgeErr) {
      console.warn('[createSessionNote] session note task complete failed', bridgeErr?.message || bridgeErr);
    }

    try {
      const ClinicalTreatmentObjectiveRating = (
        await import('../models/clinical/ClinicalTreatmentObjectiveRating.model.js')
      ).default;
      await ClinicalTreatmentObjectiveRating.linkToClinicalNote({
        agencyId: session.agency_id,
        clientId: session.client_id,
        clinicalNoteId: note.id,
        ratedByUserId: note.created_by_user_id,
        draftId: metadata?.draftId || draftIdMeta || null,
        dateOfService: metadata?.dateOfService || null
      });
    } catch (linkErr) {
      console.warn('[createSessionNote] objective rating link failed', linkErr?.message || linkErr);
    }

    res.status(201).json({ ok: true, note:await withClinicalSigningToken(await ClinicalNote.findById(note.id)) });
  } catch (error) {
    if (attachDb) {
      try { await attachDb.rollback(); }
      finally { attachDb.release(); attachDb = null; }
    }
    if (handleSchemaError(error, res)) return;
    next(error);
  }
};

export const createSessionClaim = async (req, res, next) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ error: { message: 'Validation failed', details: errors.array() } });
    }
    const sessionId = parseIntValue(req.params.sessionId);
    const session = await ClinicalSession.findById(sessionId);
    if (!session) return res.status(404).json({ error: { message: 'Clinical session not found' } });
    await ClinicalEligibilityService.ensureAgencyAccess({ requireClinicalService: true, reqUser: req.user, agencyId: session.agency_id });
    await ClinicalEligibilityService.assertAgencyHasClinicalOrg(session.agency_id);
    await ClinicalEligibilityService.assertSessionNoteEligible(session);

    if (!(await hasSchedulingBillingAccess(req.user, session.agency_id))) {
      return res.status(403).json({ error: { message: 'Billing access required. Prepare a claim through the medical billing workflow.' } });
    }
    const claim = await ClinicalClaim.create({
      clinicalSessionId: session.id,
      agencyId: session.agency_id,
      clientId: session.client_id,
      claimNumber: req.body?.claimNumber ? String(req.body.claimNumber).trim() : null,
      claimStatus: String(req.body?.claimStatus || 'PENDING').toUpperCase(),
      amountCents: Number(req.body?.amountCents || 0),
      currencyCode: String(req.body?.currencyCode || 'USD').toUpperCase(),
      claimPayload: req.body?.claimPayload ? String(req.body.claimPayload) : null,
      metadataJson: req.body?.metadata || null,
      createdByUserId: req.user.id
    });

    if (session.office_event_id) {
      await ClinicalRecordRef.upsert({
        agencyId: session.agency_id,
        clientId: session.client_id,
        officeEventId: session.office_event_id,
        clinicalSessionId: session.id,
        recordType: 'claim',
        clinicalRecordId: claim.id
      });
    }

    await logAudit(req, {
      actionType: 'clinical_claim_created',
      targetUserId: session.provider_user_id || null,
      agencyId: session.agency_id,
      clinicalSessionId: session.id,
      recordType: 'claim',
      recordId: claim.id,
      metadata: { clientId: session.client_id, officeEventId: session.office_event_id }
    });

    res.status(201).json({ ok: true, claim });
  } catch (error) {
    if (handleSchemaError(error, res)) return;
    next(error);
  }
};

export const createSessionDocument = async (req, res, next) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ error: { message: 'Validation failed', details: errors.array() } });
    }
    const sessionId = parseIntValue(req.params.sessionId);
    const session = await ClinicalSession.findById(sessionId);
    if (!session) return res.status(404).json({ error: { message: 'Clinical session not found' } });
    await ClinicalEligibilityService.ensureAgencyAccess({ requireClinicalService: true, reqUser: req.user, agencyId: session.agency_id });
    await ClinicalEligibilityService.assertAgencyHasClinicalOrg(session.agency_id);
    await ClinicalEligibilityService.assertSessionNoteEligible(session);
    const title = String(req.body?.title || '').trim();
    if (!title) return res.status(400).json({ error: { message: 'title is required' } });

    const doc = await ClinicalDocument.create({
      clinicalSessionId: session.id,
      agencyId: session.agency_id,
      clientId: session.client_id,
      title,
      documentType: req.body?.documentType ? String(req.body.documentType).trim() : null,
      storagePath: req.body?.storagePath ? String(req.body.storagePath).trim() : null,
      originalName: req.body?.originalName ? String(req.body.originalName).trim() : null,
      mimeType: req.body?.mimeType ? String(req.body.mimeType).trim() : null,
      metadataJson: req.body?.metadata || null,
      createdByUserId: req.user.id
    });

    if (session.office_event_id) {
      await ClinicalRecordRef.upsert({
        agencyId: session.agency_id,
        clientId: session.client_id,
        officeEventId: session.office_event_id,
        clinicalSessionId: session.id,
        recordType: 'document',
        clinicalRecordId: doc.id
      });
    }

    await logAudit(req, {
      actionType: 'clinical_document_created',
      targetUserId: session.provider_user_id || null,
      agencyId: session.agency_id,
      clinicalSessionId: session.id,
      recordType: 'document',
      recordId: doc.id,
      metadata: { clientId: session.client_id, officeEventId: session.office_event_id, title: doc.title || null }
    });

    res.status(201).json({ ok: true, document: doc });
  } catch (error) {
    if (handleSchemaError(error, res)) return;
    next(error);
  }
};

async function getRecordForMutation(req, res) {
  const recordType = String(req.params.recordType || '').toLowerCase();
  const id = parseIntValue(req.params.id);
  if (!id) {
    res.status(400).json({ error: { message: 'Invalid id' } });
    return null;
  }
  const model = modelByType(recordType);
  if (!model) {
    res.status(400).json({ error: { message: 'Unsupported record type' } });
    return null;
  }
  const record = await model.findById(id);
  if (!record) {
    res.status(404).json({ error: { message: 'Record not found' } });
    return null;
  }
  const session = await ClinicalSession.findById(record.clinical_session_id);
  if (!session) {
    res.status(404).json({ error: { message: 'Clinical session not found' } });
    return null;
  }
  await ClinicalEligibilityService.ensureAgencyAccess({ requireClinicalService: true, reqUser: req.user, agencyId: session.agency_id });
  await ClinicalEligibilityService.assertAgencyHasClinicalOrg(session.agency_id);
  if (recordType === 'claim' && !(await hasSchedulingBillingAccess(req.user, session.agency_id))) {
    res.status(403).json({ error: { message: 'Billing access is required to change claims' } });
    return null;
  }
  return { model, record, session, recordType };
}

export const softDeleteClinicalRecord = async (req, res, next) => {
  try {
    const loaded = await getRecordForMutation(req, res);
    if (!loaded) return;
    const { model, record, session, recordType } = loaded;
    if (recordType==='note' && (record.provider_signed_at || record.content_review_source==='provider_review')) return res.status(409).json({error:{message:'Signed or completed clinical notes cannot be deleted. Create a linked amendment version; the original stays on file.'}});
    const ok = await model.softDeleteById(record.id, req.user.id);
    if (!ok) {
      return res.status(400).json({ error: { message: 'Record cannot be deleted (already deleted or under legal hold)' } });
    }
    await logAudit(req, {
      actionType: `clinical_${recordType}_deleted`,
      targetUserId: session.provider_user_id || null,
      agencyId: session.agency_id,
      clinicalSessionId: session.id,
      recordType,
      recordId: record.id,
      metadata: { clientId: session.client_id, officeEventId: session.office_event_id, title: record.title || null }
    });
    res.json({ ok: true });
  } catch (error) {
    if (handleSchemaError(error, res)) return;
    next(error);
  }
};

export const restoreClinicalRecord = async (req, res, next) => {
  try {
    if (!isBackoffice(req.user?.role)) {
      return res.status(403).json({ error: { message: 'Admin access required' } });
    }
    const loaded = await getRecordForMutation(req, res);
    if (!loaded) return;
    const { model, record, session, recordType } = loaded;
    const ok = await model.restoreById(record.id);
    if (!ok) return res.status(400).json({ error: { message: 'Record is not deleted' } });
    await logAudit(req, {
      actionType: `clinical_${recordType}_restored`,
      targetUserId: session.provider_user_id || null,
      agencyId: session.agency_id,
      clinicalSessionId: session.id,
      recordType,
      recordId: record.id,
      metadata: { clientId: session.client_id, officeEventId: session.office_event_id, title: record.title || null }
    });
    res.json({ ok: true });
  } catch (error) {
    if (handleSchemaError(error, res)) return;
    next(error);
  }
};

export const setClinicalRecordLegalHold = async (req, res, next) => {
  try {
    if (!isBackoffice(req.user?.role)) {
      return res.status(403).json({ error: { message: 'Admin access required' } });
    }
    const loaded = await getRecordForMutation(req, res);
    if (!loaded) return;
    const { model, record, session, recordType } = loaded;
    const reason = String(req.body?.reason || '').trim();
    if (!reason) return res.status(400).json({ error: { message: 'reason is required' } });
    const ok = await model.setLegalHoldById(record.id, reason, req.user.id);
    if (!ok) return res.status(400).json({ error: { message: 'Failed to set legal hold' } });
    await logAudit(req, {
      actionType: `clinical_${recordType}_legal_hold_set`,
      targetUserId: session.provider_user_id || null,
      agencyId: session.agency_id,
      clinicalSessionId: session.id,
      recordType,
      recordId: record.id,
      metadata: { clientId: session.client_id, officeEventId: session.office_event_id, reason, title: record.title || null }
    });
    res.json({ ok: true });
  } catch (error) {
    if (handleSchemaError(error, res)) return;
    next(error);
  }
};

export const releaseClinicalRecordLegalHold = async (req, res, next) => {
  try {
    if (!isBackoffice(req.user?.role)) {
      return res.status(403).json({ error: { message: 'Admin access required' } });
    }
    const loaded = await getRecordForMutation(req, res);
    if (!loaded) return;
    const { model, record, session, recordType } = loaded;
    const ok = await model.releaseLegalHoldById(record.id, req.user.id);
    if (!ok) return res.status(400).json({ error: { message: 'Legal hold is not active' } });
    await logAudit(req, {
      actionType: `clinical_${recordType}_legal_hold_released`,
      targetUserId: session.provider_user_id || null,
      agencyId: session.agency_id,
      clinicalSessionId: session.id,
      recordType,
      recordId: record.id,
      metadata: { clientId: session.client_id, officeEventId: session.office_event_id, title: record.title || null }
    });
    res.json({ ok: true });
  } catch (error) {
    if (handleSchemaError(error, res)) return;
    next(error);
  }
};

/**
 * GET /clinical-data/documentation-queue
 * Appointment/session rows missing a signed note, across affiliated tenants.
 */
export const listDocumentationQueue = async (req, res, next) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ error: { message: 'Validation failed', details: errors.array() } });
    }
    const { listDocumentationQueue: listQueue } = await import('../services/documentationQueue.service.js');
    const agencyId = parseIntValue(req.query.agencyId || req.query.agency_id);
    if (agencyId) {
      await ClinicalEligibilityService.ensureAgencyAccess({ requireClinicalService: true, reqUser: req.user, agencyId });
    }
    const { items, clinicalUnavailable } = await listQueue({
      reqUser: req.user,
      agencyId,
      clientId: parseIntValue(req.query.clientId || req.query.client_id),
      clinicalSessionId: parseIntValue(req.query.clinicalSessionId || req.query.clinical_session_id),
      providerUserId: parseIntValue(req.query.providerUserId || req.query.provider_user_id),
      actualSessionsOnly: ['1', 'true', true, 1].includes(req.query.actualSessionsOnly),
      fromDos: req.query.fromDos || req.query.from_dos || null,
      toDos: req.query.toDos || req.query.to_dos || null,
      noteStatus: String(req.query.noteStatus || req.query.note_status || 'undocumented'),
      search: String(req.query.search || req.query.q || ''),
      limit: parseIntValue(req.query.limit) || 100
    });
    return res.json({ items, count: items.length, clinicalUnavailable: !!clinicalUnavailable });
  } catch (error) {
    if (error?.status === 403) {
      return res.status(403).json({ error: { message: error.message } });
    }
    if (handleSchemaError(error, res)) return;
    next(error);
  }
};
