import {paperReadingForStaff,reviewedPaperReadingPatch} from './paperPacketReading.service.js';
import {
  AUTHORIZATION_EVIDENCE_STATES,
  normalizeAuthorizationEvidenceState,
  isVerifiedSignatureState,
  isSchoolRoiGrantState,
  buildAuthorizationSummary
} from '../utils/paperPacketAuthorization.js';
import ClientContactAffiliation from '../models/ClientContactAffiliation.model.js';
import { normalizePaperClinicalData } from '../utils/paperPacketClinicalProjection.js';
import { contactReminderPhoneHash } from '../utils/contactReminderConsent.js';
import {withPaperProcessingClientLock} from './paperProcessingSource.service.js';
import crypto from 'node:crypto';
import {paperPacketRoiExpiresAtYmd} from '../utils/paperPacketRoiExpiry.js';
import {findSchoolPacketVersionByLabel} from './schoolPrintablePacketCache.service.js';
import {encryptDemographicsPayload,decryptDemographicsPayload} from './demographicsImport.service.js';
import {paperProcessingForReplacement} from '../utils/paperProcessingReplacement.js';
import ClientSchoolStaffRoiAccess from '../models/ClientSchoolStaffRoiAccess.model.js';
import pool from '../config/database.js';
import Client from '../models/Client.model.js';
import ClientGuardian from '../models/ClientGuardian.model.js';
import { completedGuardianAccess } from './enrollmentGuardianAccess.service.js';
import ClientPhiDocument from '../models/ClientPhiDocument.model.js';

import Agency from '../models/Agency.model.js';
import { isPaperPacketClient } from '../utils/paperPacketClient.js';
import { getLatestPaperPacketVisionEval } from './paperPacketVision.service.js';
import { markPaperPacketSignatureReceived, updateClientOnboardingDocs, acknowledgeRoiStaffOnboarding } from './clientOnboardingChecklist.service.js';
import { sendHubPortalInvitation } from './messagesHub.service.js';
import { readClientInsurance, finalizePaperInsurance } from './clientInsurance.service.js';
import { isPaperSelfPayType, paperInsuranceCompletionIssues } from '../../../frontend/src/navigation/paperInsuranceCompletion.js';
import { preparedGuardianLink } from '../utils/guardianPortalLinkState.js';
import {reactivateClientForActivity} from './clientReactivation.service.js';
import { setClientLifecycleStatus, LIFECYCLE_STATUS_KEYS } from './clientLifecycleStatus.service.js';
import {
  EXCEPTION_CODES,
  normalizeExceptionsList,
  recordSessionProgress,
  getProcessingHistory
} from './enrollmentPacketQueue.service.js';

const fail = (message, status = 400) => Object.assign(new Error(message), { status });
const object = value => { if (!value) return {}; if (typeof value === 'object') return value; try { return JSON.parse(value); } catch { return {}; } };
export const PAPER_PROCESSING_STEPS = ['demographics', 'guardian1', 'guardian2', 'school', 'insurance', 'consents'];
export const paperProcessingState = client => object(client?.onboarding_docs_json).paperProcessing || { completedSteps: [], invitations: {} };
const dependencies = overrides => ({ contacts:ClientContactAffiliation, clients: Client, guardians: ClientGuardian, documents: ClientPhiDocument, agencies: Agency,
  reactivate:reactivateClientForActivity,versions:findSchoolPacketVersionByLabel,staff:ClientSchoolStaffRoiAccess,encryptDraft:encryptDemographicsPayload,decryptDraft:decryptDemographicsPayload,
  vision: getLatestPaperPacketVisionEval, send: sendHubPortalInvitation, markSignatures: markPaperPacketSignatureReceived,
  markDocuments: updateClientOnboardingDocs, acknowledgeRoi: acknowledgeRoiStaffOnboarding, insurance:readClientInsurance,
  finalizeInsurance:finalizePaperInsurance,
  setLifecycleStatus: setClientLifecycleStatus,
  queueInsuranceFollowUp:async(...args)=>(await import('./insuranceVerificationTask.service.js')).queueInsuranceVerificationSafely(...args),
  recordSession: recordSessionProgress,
  database: pool, ...overrides });

async function inspectPaperInsurance(client, typeId, deps) {
  const [[type]] = await deps.database.execute('SELECT id,insurance_key,label FROM insurance_types WHERE id=? AND agency_id=? AND is_active=1', [Number(typeId)||0, client.agency_id]);
  if (!type) throw fail('Select the insurance or self-pay category shown on the paper packet.');
  if (isPaperSelfPayType(type)) return {type,missingFields:[],fingerprint:null};
  const insurance = await deps.insurance(client.id, client.agency_id, deps.database);
  return {type,missingFields:paperInsuranceCompletionIssues(insurance),fingerprint:crypto.createHash('sha256').update(JSON.stringify({categoryId:Number(type.id),insurance})).digest('hex')};
}

async function readClient(clientId, deps) {
  const client = await deps.clients.findById(clientId, { includeSensitive: true });
  if (!client) throw fail('Client not found', 404);
  if (!isPaperPacketClient(client) || !Number(client.organization_id)) throw fail('This workflow is for an uploaded school paper packet.');
  return client;
}
async function writeState(client,state,actorId,deps,roiExpiresAt=null){
  const docs=object(client.onboarding_docs_json);
  if(Number(docs.paperPacketSource?.documentId)&&Number(state.documentId)!==Number(docs.paperPacketSource.documentId))throw fail('The packet source changed. Reload the current packet before continuing.',409);
  const expectedRevision=Number(docs.paperProcessing?.workingDraftRevision||0);
  const sourceId=Number(docs.paperPacketSource?.documentId||docs.paperProcessing?.documentId||state.documentId);
  state.workingDraftRevision=expectedRevision+1;
  if(deps.clients===Client)await compareAndSetPaperProcessingState({clientId:client.id,agencyId:client.agency_id,schoolId:client.organization_id,sourceId,expectedRevision,state,roiExpiresAt},deps.database);
  else await deps.clients.update(client.id,{onboarding_docs_json:JSON.stringify({...docs,paperProcessing:state}),...(roiExpiresAt?{roi_expires_at:roiExpiresAt}:{})},actorId);
  client.onboarding_docs_json={...docs,paperProcessing:state};
}
/** Atomic metadata-only save: no delayed draft may overwrite a replacement or newer worker. */
export async function compareAndSetPaperProcessingState({clientId,agencyId,schoolId,sourceId,expectedRevision,state,roiExpiresAt=null},db=pool){
 const [result]=await db.execute(`UPDATE clients SET onboarding_docs_json=JSON_SET(COALESCE(NULLIF(onboarding_docs_json,''),JSON_OBJECT()),'$.paperProcessing',CAST(? AS JSON)),roi_expires_at=COALESCE(?,roi_expires_at)
 WHERE id=? AND agency_id=? AND organization_id=? AND COALESCE(CAST(JSON_UNQUOTE(JSON_EXTRACT(onboarding_docs_json,'$.paperPacketSource.documentId')) AS UNSIGNED),CAST(JSON_UNQUOTE(JSON_EXTRACT(onboarding_docs_json,'$.paperProcessing.documentId')) AS UNSIGNED),?)=?
 AND COALESCE(CAST(JSON_UNQUOTE(JSON_EXTRACT(onboarding_docs_json,'$.paperProcessing.workingDraftRevision')) AS UNSIGNED),0)=?`,[JSON.stringify(state),roiExpiresAt,clientId,agencyId,schoolId,sourceId,sourceId,expectedRevision]);
 if(Number(result?.affectedRows)!==1)throw fail('The packet source or working draft changed. Reload the current packet before continuing.',409);
}

async function sourceDocument(client, documentId, deps, {historicalRead=false}={}) {
  const doc = documentId ? await deps.documents.findSchoolPaperPacket(client.id, Number(documentId)) : null;
  if (!doc || Number(doc.client_id) !== Number(client.id) || Number(doc.agency_id) !== Number(client.agency_id)
    || (!historicalRead && Number(doc.school_organization_id)!==Number(client.organization_id)) || !(doc.referral_draft_id || doc.source_referral_draft_id) || doc.removed_at || doc.scan_status !== 'clean') throw fail('Select the uploaded packet after its file check is complete.');
  return doc;
}
export async function paperProcessingSourceDocument(clientId, documentId, overrides = {}) {
  const deps = dependencies(overrides);
  return sourceDocument(await readClient(clientId, deps), documentId, deps,{historicalRead:true});
}
export async function paperProcessingContext(clientId, overrides = {}) {
  const deps = dependencies(overrides), client = await readClient(clientId, deps);
  const [guardians, school, vision, documents] = await Promise.all([deps.guardians.listForClient(client.id), deps.agencies.findById(client.organization_id), deps.vision(client.id), deps.documents.findSchoolPaperPacketsForClient(client.id)]);
  const state = paperProcessingState(client);
  const contacts = (await Promise.all([state.guardian1ContactId,state.guardian2ContactId].filter(Boolean).map(id=>deps.contacts.findById(id)))).filter(contact=>contact && Number(contact.client_id)===Number(client.id) && Number(contact.agency_id)===Number(client.agency_id));
  const fields = ['id','agency_id','organization_id','full_name','date_of_birth','gender','grade','address_street','address_apt','address_city','address_state','address_zip','preferred_language','primary_parent_language','insurance_type_id','school_year','referral_date','submission_date','client_status_id','client_status_key'];
  const history = await getProcessingHistory({ clientId: client.id, agencyId: client.agency_id }, deps.database).catch(() => ({ session: null, events: [] }));
  return { packetReading:paperReadingForStaff(client),client: Object.fromEntries(fields.map(key => [key, client[key] ?? null])), schoolName: school?.name || '',
    session: history.session || null,
    exceptionCodes: EXCEPTION_CODES,
    documents: (documents || []).filter(doc => (doc.referral_draft_id || doc.source_referral_draft_id || doc.document_type === 'paper_enrollment_packet') && !doc.removed_at
      && Number(doc.client_id) === Number(client.id) && Number(doc.agency_id) === Number(client.agency_id) && (!doc.school_organization_id || Number(doc.school_organization_id) === Number(client.organization_id)))
      .map(doc => ({ id:doc.id, original_name:doc.original_name, mime_type:doc.mime_type, scan_status:doc.scan_status, submittedDate: sourceDate(doc) })),
    contacts: contacts.map(contact=>({id:contact.id,agencyContactId:contact.agency_contact_id,fullName:contact.contact_full_name,email:contact.contact_email,phone:contact.contact_phone,relationshipTitle:contact.relationship_type})),
    state: publicState(paperProcessingState(client)), workingDraft:readWorkingDraft(client,deps), guardians: guardians.map(g => ({ guardian_user_id:g.guardian_user_id,
      first_name:g.first_name,last_name:g.last_name,email:g.email,phone_number:g.phone ?? g.phone_number ?? '',
      relationship_title:g.relationship_title,relationship_type:g.relationship_type,access_enabled:g.access_enabled,permissions_json:g.permissions_json })),
    reviewDefaults: packetReviewDefaults(client, vision, documents, guardians),
    packetRead: vision ? { id:vision.id,documentId:vision.phi_document_id,status:vision.status,versionLabel:vision.detected_version_label,
      roiSignatureDetected:!!vision.roi_signature_detected,disclosureSignatureDetected:!!vision.disclosure_signature_detected,
      locale:object(vision.raw_summary || vision.raw_vision_summary_json).packetLocale || null,
      hasReviewHints:!!object(vision.raw_summary || vision.raw_vision_summary_json).reviewHints,
      reviewReasons:vision.review_reasons || [] } : null };
}

function sourceDate(doc = {}) {
  const value = doc.source_submission_date || doc.submission_date || doc.source_submitted_at || doc.uploaded_at || doc.created_at;
  return value instanceof Date ? value.toISOString().slice(0, 10) : calendar(String(value || '').slice(0, 10));
}
function packetReviewDefaults(client, vision, documents = [], guardians = []) {
  const summary = object(vision?.raw_summary || vision?.raw_vision_summary_json);
  const hints = object(summary.reviewHints);
  const doc = documents.find(item => Number(item.id) === Number(vision?.phi_document_id)) || {};
  const submittedDate = sourceDate(doc) || calendar(String(summary.submittedAt || '').slice(0, 10));
  const state = paperProcessingState(client);
  const guardian = guardians.find(item => Number(item.guardian_user_id) === Number(state.guardian1Id)) || guardians[0];
  let packetGuardian = '';
  if (client.paper_packet_demo_candidate_enc) {
    try { packetGuardian = decryptDemographicsPayload(client.paper_packet_demo_candidate_enc)?.guardianName || ''; } catch { /* missing candidate remains reviewable */ }
  }
  const signerName = packetGuardian || [guardian?.first_name, guardian?.last_name].filter(Boolean).join(' ');
  const result = { locale: hints.locale || summary.packetLocale || null, submittedDate, signerName };
  for (const key of ['roi', 'disclosure']) {
    const hint = object(hints[key]);
    result[key] = { signerName, signedDate: calendar(hint.signedDate) || submittedDate || '', dateSource: calendar(hint.signedDate) ? 'paper' : submittedDate ? 'submission' : null, page: Number.isInteger(hint.page) && hint.page > 0 ? hint.page : null };
  }
  return result;
}
export async function savePaperProcessingStep(input, overrides = {}) {
  const deps = dependencies(overrides);
  return withPacketLock(input.clientId, deps, connection => saveStep(input, {...deps,packetConnection:connection}));
}
async function saveStep({ clientId, actorId, step, data = {} }, overrides = {}) {
  const deps = dependencies(overrides), client = await readClient(clientId, deps);
  if(step==='draft')return saveWorkingDraft(client,data,actorId,deps);
  if (!PAPER_PROCESSING_STEPS.includes(step)) throw fail('Unknown paper-packet step.');
  let state = { ...paperProcessingState(client) };
  if (state.processedAt) throw fail('This packet has already been processed. Use the client profile for later changes.', 409);
  if (step === 'demographics') {
    const doc = await sourceDocument(client, data.documentId, deps);
    const currentSource=Number(object(client.onboarding_docs_json).paperPacketSource?.documentId||0);if(currentSource&&currentSource!==Number(doc.id))throw fail('Select the current uploaded packet before saving these entries.',409);
    const first = String(data.firstName || '').trim(), middle = String(data.middleName || '').trim(), last = String(data.lastName || '').trim(), suffix = String(data.suffix || '').trim(), preferredName = String(data.preferredName || '').trim();
    const dob = String(data.dateOfBirth || '').trim();
    if (!first || !last || !/^\d{4}-\d{2}-\d{2}$/.test(dob) || !Number.isFinite(Date.parse(`${dob}T12:00:00Z`))
      || new Date(`${dob}T12:00:00Z`).toISOString().slice(0,10) !== dob) throw fail('Enter the client’s first name, last name and a valid date of birth.');
    const patch = { full_name:[first, middle, last, suffix].filter(Boolean).join(' '),date_of_birth:dob };
    for (const key of ['gender','grade','address_street','address_apt','address_city','address_state','address_zip','preferred_language']) {
      if (data[key] != null) patch[key] = String(data[key]).trim().slice(0,255);
    }
    state.nameParts = { firstName: first, middleName: middle || null, lastName: last, suffix: suffix || null, preferredName: preferredName || null };
    if (data.duplicateReviewed === true) state.duplicateReviewedAt = new Date().toISOString();
    if (data.fieldProvenance && typeof data.fieldProvenance === 'object') {
      state.fieldProvenance = { ...(state.fieldProvenance || {}), ...data.fieldProvenance };
    }
    const reviewedResponses=reviewedPaperReadingPatch(client,data.englishResponses,actorId,{encrypt:deps.encryptDraft,documentId:doc.id});
    if(reviewedResponses)patch.paper_packet_demo_candidate_enc=reviewedResponses;
    await deps.clients.update(client.id, patch, actorId);
    if (state.documentId && Number(state.documentId) !== Number(doc.id)) {
      // Keep entered demographics/contact/coverage data; the replacement needs
      // a fresh human review of its consent evidence.
      state = paperProcessingForReplacement(state,doc.id);
    }
    state.documentId = Number(doc.id);
  } else if (step === 'guardian1' || step === 'guardian2') {
    if (step === 'guardian2' && data.notListed === true) { state.guardian2Id=null;state.guardian2ContactId=null;state.guardian2ContactIds=[]; }
    else if (data.contactOnly === true && Number(data.affiliationId)) {
      const contact=await deps.contacts.findById(Number(data.affiliationId));
      if(!contact||Number(contact.client_id)!==Number(client.id)||Number(contact.agency_id)!==Number(client.agency_id)||Number(contact.is_active)!==1)throw fail('Select a saved contact for this client.');
      state[`${step}Id`]=null;state[`${step}ContactId`]=Number(contact.id);
      if(step==='guardian2')state.guardian2ContactIds=[Number(contact.id)];
    } else if(step==='guardian2'&&data.contactOnly===true){
      state.guardian2Id=null;const contacts=await deps.contacts.listForClient(client.id);state.additionalContactIds=contacts.map(row=>Number(row.id));state.guardian2ContactIds=contacts.filter(row=>['parent','guardian','parent_guardian'].includes(String(row.relationship_type).toLowerCase())).map(row=>Number(row.id));
      if(!contacts.length)throw fail('Save the other parent or an additional contact, or select that no other parent is listed.');
    } else {
      const guardianId = Number(data.guardianUserId), link = await deps.guardians.getLink({clientId:client.id,guardianUserId:guardianId});
      if (!link) throw fail('Connect the parent, guardian or client contact before continuing.');
      if (guardianId === Number(state[step === 'guardian2' ? 'guardian1Id' : 'guardian2Id'])) throw fail('The second guardian needs their own account and email.');
      state[`${step}Id`] = guardianId;
      if(Number(link.access_enabled)!==1 && !preparedGuardianLink(link) && data.reactivateConfirmed === true)state.reactivationGuardianIds=[...new Set([...(state.reactivationGuardianIds || []),guardianId])];
      state[`${step}ContactId`]=null;
    }
  } else if (step === 'school') {
    if (data.schoolConfirmed !== true || !['yes','no','unsure'].includes(data.sharedCustody)) throw fail('Confirm the school and the custody/decision-making information on the paper packet.');
    if (data.sharedCustody === 'yes' && !state.guardian2Id && !state.guardian2ContactId && !state.guardian2ContactIds?.length) throw fail('Shared custody requires the other guardian’s contact. Complete the second-parent step.');
    state.sharedCustody = data.sharedCustody;
    const referralPatch = {};
    const schoolYear = String(data.schoolYear || '').trim().slice(0, 32);
    const referralDate = calendar(data.referralDate);
    if (data.referralDate && !referralDate) throw fail('Enter a valid referral date (YYYY-MM-DD).');
    if (schoolYear) referralPatch.school_year = schoolYear;
    if (referralDate) referralPatch.referral_date = referralDate;
    if (Object.keys(referralPatch).length) {
      await deps.clients.update(client.id, referralPatch, actorId);
    }
    state.referral = {
      ...(state.referral || {}),
      ...(schoolYear ? { schoolYear } : {}),
      ...(referralDate ? { referralDate } : {}),
      ...(data.referralSource !== undefined ? { referralSource: String(data.referralSource || '').trim().slice(0, 120) || null } : {}),
      ...(data.packetReceiptDate !== undefined ? { packetReceiptDate: calendar(data.packetReceiptDate) || null } : {}),
      ...(data.requestedServices !== undefined ? { requestedServices: Array.isArray(data.requestedServices) ? data.requestedServices.slice(0, 20) : [] } : {}),
      ...(data.referralReasons !== undefined ? { referralReasons: String(data.referralReasons || '').trim().slice(0, 1000) || null } : {})
    };
    if (data.clinicalReviewRequired !== undefined) {
      state.clinicalReviewRequired = Boolean(data.clinicalReviewRequired);
    }
    if (data.additionalResponsesReviewed === true) {
      state.additionalResponsesReviewedAt = new Date().toISOString();
      state.additionalResponsesReviewedByUserId = Number(actorId);
    }
    if (data.psc17 !== undefined || data.clinicalIntake !== undefined) {
      const normalizedClinical = normalizePaperClinicalData({
        psc17: data.psc17 !== undefined ? data.psc17 : state.clinicalData?.psc17?.responses,
        clinicalIntake: data.clinicalIntake !== undefined ? data.clinicalIntake : state.clinicalData?.clinicalIntake
      });
      state.clinicalData = normalizedClinical;
      if (normalizedClinical?.psc17?.total?.elevated === true) {
        state.clinicalReviewRequired = true;
      }
    }
  } else if (step === 'insurance') {
    if (data.reviewed !== true) throw fail('Review and save the insurance or self-pay information before continuing.');
    const {type,missingFields,fingerprint} = await inspectPaperInsurance(client, data.insuranceTypeId, deps);
    state.insuranceReview={categoryId:Number(type.id),missingFields,followUpRequired:missingFields.length>0,coverageVerifiedByThisStep:false,fingerprint,reviewedAt:new Date().toISOString(),reviewedByUserId:Number(actorId)};
    await deps.clients.update(client.id, {insurance_type_id:Number(type.id)}, actorId);
  } else if (step === 'consents') {
    return saveReviewedConsent({client,state,data,actorId,deps});
  }
  state.completedSteps = [...new Set([...(state.completedSteps || []), step])];
  delete state.workingDraftEnc;
  const nowIso = new Date().toISOString();
  if (!state.startedAt) { state.startedAt = nowIso; state.startedByUserId = Number(actorId) || null; }
  state.stepTimestamps = { ...(state.stepTimestamps || {}), [step]: { savedAt: nowIso, savedByUserId: Number(actorId) || null } };
  state.updatedAt = nowIso;
  if (state.followUpStatus === 'needs_followup' && data.clearFollowUp === true) {
    state.followUpStatus = null;
  }
  await writeState(client, state, actorId, deps,step==='consents'?state.consentReview?.roiExpiresAt:null);
  if (state.documentId && typeof deps.recordSession === 'function') {
    await deps.recordSession({
      clientId: client.id,
      agencyId: client.agency_id,
      schoolOrganizationId: client.organization_id,
      documentId: state.documentId,
      actorUserId: actorId,
      stepKey: step,
      provenanceSummary: state.fieldProvenance || undefined,
      clinicalReviewRequired: state.clinicalReviewRequired,
      eventType: 'step_saved',
      eventDetails: { step, completedSteps: state.completedSteps }
    }, deps.database).catch(() => null);
  }
  return publicState(state);
}

/**
 * Move an incomplete packet to the follow-up queue with structured exceptions,
 * preserving all verified steps so other packets are never blocked.
 */
export async function movePacketToFollowUp({ clientId, actorId, documentId = null, exceptions = [], note = '' }, overrides = {}) {
  const deps = dependencies(overrides);
  return withPacketLock(clientId, deps, async () => {
    const client = await readClient(clientId, deps);
    const state = { ...paperProcessingState(client) };
    if (state.processedAt) throw fail('This packet has already been processed.', 409);
    const normalized = normalizeExceptionsList(exceptions).map((item) => ({
      ...item,
      createdByUserId: item.createdByUserId || Number(actorId) || null
    }));
    if (!normalized.length) throw fail('Record at least one structured exception reason before moving this packet to follow-up.');
    const docId = Number(documentId || state.documentId || object(client.onboarding_docs_json).paperPacketSource?.documentId || 0) || null;
    if (docId) state.documentId = docId;
    state.exceptions = normalized;
    state.followUpStatus = 'needs_followup';
    state.followUpNote = String(note || '').trim().slice(0, 1000) || null;
    state.followUpUpdatedAt = new Date().toISOString();
    state.followUpUpdatedByUserId = Number(actorId) || null;
    state.updatedAt = state.followUpUpdatedAt;
    if (normalized.some((e) => e.code === 'clinical_review_required')) {
      state.clinicalReviewRequired = true;
    }
    await writeState(client, state, actorId, deps);
    if (docId && typeof deps.recordSession === 'function') {
      await deps.recordSession({
        clientId: client.id,
        agencyId: client.agency_id,
        schoolOrganizationId: client.organization_id,
        documentId: docId,
        actorUserId: actorId,
        queueStatus: 'needs_followup',
        exceptions: normalized,
        clinicalReviewRequired: state.clinicalReviewRequired,
        eventType: 'moved_to_followup',
        eventDetails: { exceptionCount: normalized.length, codes: normalized.map((e) => e.code) }
      }, deps.database).catch(() => null);
    }
    return publicState(state);
  });
}

async function withPacketLock(clientId,deps,action){return withPaperProcessingClientLock(clientId,action,deps.database);}

export async function completePaperProcessing(input, overrides = {}) {
  const deps = dependencies(overrides);
  return withPacketLock(input.clientId, deps, () => complete(input, deps));
}
async function complete({clientId, actorId, signaturesConfirmed, staffRoiConfirmed, allowIncompleteAuthorization = false, sendInvitations = false}, deps) {
    let client = await readClient(clientId, deps), state = { ...paperProcessingState(client) };
    if (!state.processedAt && PAPER_PROCESSING_STEPS.some(step => !(state.completedSteps || []).includes(step))) throw fail('Complete each packet-processing step first.');
    await sourceDocument(client, state.documentId, deps);
    const vision = await deps.vision(client.id);
    if (!state.processedAt) {
      const insurance=await inspectPaperInsurance(client, client.insurance_type_id, deps);
      state.insuranceReview={...(state.insuranceReview||{}),categoryId:Number(insurance.type.id),missingFields:insurance.missingFields,followUpRequired:insurance.missingFields.length>0,coverageVerifiedByThisStep:false,fingerprint:insurance.fingerprint};
      const hasHumanConsentReview = state.consentReview?.kind === 'human_source_review';
      const roiState = hasHumanConsentReview
        ? normalizeAuthorizationEvidenceState(state.consentReview?.roi?.evidenceState || state.consentReview?.roi?.status)
        : AUTHORIZATION_EVIDENCE_STATES.VERIFIED_PAPER_SIGNATURE;
      const disclosureState = hasHumanConsentReview
        ? normalizeAuthorizationEvidenceState(state.consentReview?.disclosure?.evidenceState || state.consentReview?.disclosure?.status)
        : AUTHORIZATION_EVIDENCE_STATES.VERIFIED_PAPER_SIGNATURE;
      const roiVerified = isVerifiedSignatureState(roiState);
      const disclosureVerified = isVerifiedSignatureState(disclosureState);
      const roiDeclined = roiState === AUTHORIZATION_EVIDENCE_STATES.DECLINED_OPTIONAL_AUTHORIZATION;

      if (roiState === AUTHORIZATION_EVIDENCE_STATES.UNCERTAIN_SIGNATURE || disclosureState === AUTHORIZATION_EVIDENCE_STATES.UNCERTAIN_SIGNATURE) {
        throw fail('Uncertain signatures cannot be completed. Resolve the signature evidence first.');
      }
      if (roiState === AUTHORIZATION_EVIDENCE_STATES.VERBAL_ACKNOWLEDGMENT) {
        throw fail('Verbal acknowledgment cannot satisfy a signed school ROI requirement.');
      }

      const incompleteRequested = allowIncompleteAuthorization === true || (!roiVerified || !disclosureVerified);
      if (incompleteRequested && allowIncompleteAuthorization !== true) {
        throw fail('Confirm the existing paper signatures and matched staff ROI selections.');
      }
      if (!incompleteRequested && (signaturesConfirmed !== true || staffRoiConfirmed !== true)) {
        throw fail('Confirm the existing paper signatures and matched staff ROI selections.');
      }
      if (incompleteRequested && staffRoiConfirmed !== true) {
        throw fail('Confirm the school staff release review before continuing.');
      }
      if (!incompleteRequested) {
        assertPacketMatch(client, state, vision);
      } else {
        if (!vision || Number(vision.phi_document_id) !== Number(state.documentId) || !hasHumanConsentReview || Number(state.consentReview.evaluationId) !== Number(vision.id)) {
          throw fail('The packet reading changed. Reopen and review the current source before completing.', 409);
        }
      }
      if(hasHumanConsentReview){const current=await deps.staff.listSchoolStaffRosterForClient({clientId:client.id,schoolOrganizationId:client.organization_id,roiExpiresAt:roiVerified ? client.roi_expires_at : null});const key=rows=>JSON.stringify(rows.map(row=>({schoolStaffUserId:Number(row.schoolStaffUserId||row.school_staff_user_id),state:row.state||row.effective_access_state||row.access_level||'packet'})).sort((a,b)=>a.schoolStaffUserId-b.schoolStaffUserId));if(key(current)!==key(state.consentReview.staffSelections))throw fail('School staff selections changed after the paper review. Review and save the release step again.',409);}
      if(state.guardian2ContactId){const contact=await deps.contacts.findById(state.guardian2ContactId);if(!contact||Number(contact.client_id)!==Number(client.id)||Number(contact.agency_id)!==Number(client.agency_id))throw fail('The other parent’s contact changed. Review the contacts step again.',409);}
      else if(state.guardian2ContactIds?.length){const contacts=await deps.contacts.listForClient(client.id);if(state.guardian2ContactIds.some(id=>!contacts.some(row=>Number(row.id)===Number(id))))throw fail('The other parent’s contact changed. Review the contacts step again.',409);}
      if (!['yes', 'no'].includes(state.sharedCustody)) throw fail('Clarify custody/decision-making rights before finishing this packet.');
      if ((!state.guardian1Id && !state.guardian1ContactId) || (state.guardian2Id && Number(state.guardian1Id) === Number(state.guardian2Id))) throw fail('Save distinct contacts for the parent or client.');
      if (state.sharedCustody === 'yes' && !state.guardian2Id && !state.guardian2ContactId && !state.guardian2ContactIds?.length) throw fail('Complete the second guardian’s portal contact.');

      const pendingSignatureTasks = [];
      const nowIso = new Date().toISOString();
      if (!roiVerified && !roiDeclined) {
        pendingSignatureTasks.push({
          key: 'roi_signature',
          label: 'Signed school ROI required — verbal acknowledgment cannot authorize school-staff access',
          status: 'pending',
          evidenceState: roiState || AUTHORIZATION_EVIDENCE_STATES.OUTSTANDING_REQUIRED_AUTHORIZATION,
          createdAt: nowIso
        });
      }
      if (!disclosureVerified) {
        pendingSignatureTasks.push({
          key: 'consent_signature',
          label: disclosureState === AUTHORIZATION_EVIDENCE_STATES.VERBAL_ACKNOWLEDGMENT
            ? 'Packet consent verbal acknowledgment recorded — written signature still required'
            : 'Signed packet consent/disclosure required',
          status: 'pending',
          evidenceState: disclosureState || AUTHORIZATION_EVIDENCE_STATES.OUTSTANDING_REQUIRED_AUTHORIZATION,
          createdAt: nowIso
        });
      }
      const authorizationComplete = disclosureVerified && (roiVerified || roiDeclined);
      state.pendingSignatureTasks = pendingSignatureTasks;
      state.roiAuthorizationVerified = roiVerified;
      state.disclosureAuthorizationVerified = disclosureVerified;

      if (disclosureVerified) {
        await deps.markSignatures({
          clientId: client.id,
          actorUserId: actorId,
          packetVersionLabel: state.consentReview?.versionLabel || vision.detected_version_label,
          packetLocale: state.consentReview?.locale || 'en',
          paperRoiSignedDate: roiVerified ? (state.consentReview?.roi?.signedDate || null) : null
        });
      }
      await deps.markDocuments({clientId:client.id,actorUserId:actorId,items:[{key:'roi',status:roiVerified ? 'present' : (roiDeclined ? 'declined' : 'missing')}]});
      if (roiVerified) {
        await deps.acknowledgeRoi({clientId:client.id,actorUserId:actorId});
      }
      client = await readClient(clientId, deps);
      state.processedAt = nowIso; state.processedByUserId = actorId;
      state.enrollmentCompletedAt = nowIso;
      state.authorizationCompletedAt = authorizationComplete ? nowIso : null;
      state.authorizationSummary = buildAuthorizationSummary({ roiState, disclosureState, enrollmentCompletedAt: nowIso });
      state.verifiedGuardianIds = [state.guardian1Id,state.guardian2Id].filter(Boolean).map(Number);
      state.signatureSourceDocumentId = roiVerified ? Number(state.documentId) : null;
      state.packetEvaluationId = Number(vision.id); delete state.workingDraftEnc;
      const verifiedDocSignedDate = (disclosureVerified && calendar(state.consentReview?.disclosure?.signedDate))
        || (roiVerified && calendar(state.consentReview?.roi?.signedDate))
        || null;
      await deps.clients.update(
        client.id,
        {
          guardian_portal_enabled: 1,
          ...(verifiedDocSignedDate ? { submission_date: verifiedDocSignedDate } : {})
        },
        actorId
      );
      state.followUpStatus = null;
      await writeState(client, state, actorId, deps);
      // Advance status accurately:
      // - Required authorizations complete (disclosure verified AND ROI verified or explicitly declined-optional) -> Needs Day Assignment
      // - Outstanding required authorization -> Pending Corrections (without granting unauthorized school-staff ROI access)
      if (typeof deps.setLifecycleStatus === 'function' && (deps.clients === Client || overridesHasStatus(deps))) {
        const targetStatusKey = authorizationComplete
          ? LIFECYCLE_STATUS_KEYS.NEEDS_DAY_ASSIGNMENT
          : LIFECYCLE_STATUS_KEYS.PENDING_CORRECTIONS;
        const statusNote = authorizationComplete
          ? (roiDeclined
            ? 'Paper packet enrollment completed with optional school ROI declined (no school-staff ROI access granted); ready for day and provider assignment'
            : 'Paper packet processed with all signatures verified; ready for day and provider assignment')
          : 'Paper packet enrollment completed with outstanding required authorization(s) — no unauthorized school-staff ROI access granted';
        await deps.setLifecycleStatus({
          clientId: client.id,
          statusKey: targetStatusKey,
          actorUserId: actorId,
          note: statusNote
        }).catch(() => null);
      }
      // Apply appointment reminder & written SMS opt-in preferences recorded from the paper packet
      if (state.remindersAndLocation?.reminderPreference && deps.contacts?.listForClient && deps.contacts?.update) {
        try {
          const pref = state.remindersAndLocation.reminderPreference;
          const emailOn = pref === 'both' || pref === 'email_only';
          const smsOn = pref === 'both' || pref === 'sms_only';
          const smsSigned = Boolean(state.remindersAndLocation.smsOptInSigned) && smsOn;
          const contacts = await deps.contacts.listForClient(client.id);
          const primaryContact = (contacts || []).find((c) => Number(c.id) === Number(state.guardian1ContactId)) || (contacts || [])[0] || null;
          if (primaryContact?.id) {
            const phoneForHash = state.remindersAndLocation.reminderPhone || primaryContact.contact_phone || primaryContact.phone || '';
            const phoneHash = phoneForHash ? contactReminderPhoneHash(phoneForHash) : null;
            await deps.contacts.update(primaryContact.id, {
              emailRemindersEnabled: emailOn ? 1 : 0,
              smsRemindersEnabled: smsOn ? 1 : 0,
              ...(smsSigned && phoneHash ? {
                smsOptIn: 1,
                smsConsentStatus: 'opted_in',
                smsConsentEventAt: new Date()
              } : {})
            });
            if (smsSigned && phoneHash && deps.database?.execute) {
              await deps.database.execute(
                `UPDATE client_contact_affiliations
                    SET sms_opt_in = 1, sms_consent_status = 'opted_in', sms_consent_phone_hash = ?, sms_consent_event_at = NOW()
                  WHERE id = ? AND client_id = ?`,
                [phoneHash, primaryContact.id, client.id]
              ).catch(() => null);
            }
          }
        } catch {
          // Reminder preference sync is best-effort and never blocks packet completion.
        }
      }
    }
    // Eligibility starts only after the completed packet is durably submitted.
    if(['inactive','terminated'].includes(String(client.client_status_key||'').toLowerCase())||client.status==='ARCHIVED'){
      await deps.reactivate({clientId:client.id,agencyId:client.agency_id,trigger:'form_submission',sourceId:`paper-document:${state.documentId}`,occurredAt:state.processedAt,actorUserId:actorId},{db:deps.database});
    }
    // Coverage gaps and payer failures belong to billing, not the packet processor.
    if(!state.insuranceSubmission || state.insuranceSubmission.retryRequired) {
      let insuranceType = null;
      try {
        const {type}=await inspectPaperInsurance(client,client.insurance_type_id,deps);
        insuranceType = type;
        const result=isPaperSelfPayType(type)?{status:'not_required'}:await deps.finalizeInsurance({clientId:client.id,agencyId:client.agency_id,documentId:state.documentId,actorId},deps.database);
        state.insuranceSubmission={...result,submittedAt:new Date().toISOString()};
      } catch {
        state.insuranceSubmission={status:'billing_follow_up',retryRequired:true,submittedAt:new Date().toISOString()};
      }
      // Always create or update the idempotent insurance verification work item for non-self-pay packets
      // so Hannah / the agency's configured insurance verification team receives the handoff without duplicates.
      const isSelfPay = insuranceType ? isPaperSelfPayType(insuranceType) : false;
      if (isSelfPay) {
        state.insuranceHandoff = { status: 'not_required', taskId: null, routedAt: new Date().toISOString() };
      } else {
        const reason = state.insuranceSubmission.retryRequired
          ? 'eligibility_error'
          : (state.insuranceReview?.followUpRequired ? 'missing_member_id' : 'verification_pending');
        const taskId = await deps.queueInsuranceFollowUp({
          agencyId: client.agency_id,
          clientId: client.id,
          actorUserId: actorId,
          reason
        }, deps.database).catch(() => null);
        state.insuranceHandoff = {
          status: taskId ? (state.insuranceHandoff?.taskId ? 'updated' : 'created') : (state.insuranceSubmission.retryRequired ? 'failed' : 'created'),
          taskId: Number(taskId) || null,
          reason,
          routedAt: new Date().toISOString()
        };
      }
      await writeState(client,state,actorId,deps);
    }
    if (state.documentId && typeof deps.recordSession === 'function') {
      await deps.recordSession({
        clientId: client.id,
        agencyId: client.agency_id,
        schoolOrganizationId: client.organization_id,
        documentId: state.documentId,
        actorUserId: actorId,
        completed: true,
        insuranceTaskId: state.insuranceHandoff?.taskId ?? null,
        insuranceHandoffStatus: state.insuranceHandoff?.status || 'not_required',
        clinicalReviewRequired: state.clinicalReviewRequired,
        provenanceSummary: state.fieldProvenance || undefined,
        eventType: 'processing_completed',
        eventDetails: {
          insuranceHandoff: state.insuranceHandoff || null,
          statusUpdatedTo: LIFECYCLE_STATUS_KEYS.IN_PROCESS
        }
      }, deps.database).catch(() => null);
    }
    // Activate prepared contacts only after the authoritative signed-paper review is saved.
    const activationBlocked=new Set();
    if(!state.guardianAccessFinalizedAt) {
      for (const guardianId of (state.verifiedGuardianIds || [])) {
        const link = await deps.guardians.getLink({clientId:client.id,guardianUserId:guardianId});
        if (!link) { activationBlocked.add(Number(guardianId)); continue; }
        try {
          const access=await completedGuardianAccess({clientId:client.id,guardianUserId:guardianId,link},deps.database);
          await deps.guardians.upsertLink({clientId:client.id,guardianUserId:guardianId,
            relationshipType:link.relationship_type || 'guardian',relationshipTitle:link.relationship_title || 'Parent / guardian',
            ...access,permissionsJson:{...access.permissionsJson,
              paperPacketVerification:{documentId:Number(state.documentId),actorUserId:actorId,verifiedAt:new Date().toISOString()}},createdByUserId:actorId});
        }
        catch(error){activationBlocked.add(Number(guardianId));state.invitations={...(state.invitations||{}),[guardianId]:{status:'blocked',reason:error.message || 'Portal access could not be finalized. Review this contact and retry.'}};}
      }
      if(!activationBlocked.size)state.guardianAccessFinalizedAt=new Date().toISOString();
      await writeState(client,state,actorId,deps);
    }
    // The completed packet and verified portal access must be saved before sending.
    if (sendInvitations !== true) return publicState(state);
    state.invitations = { ...(state.invitations || {}) };
    const recipientIds = state.verifiedGuardianIds || [state.guardian1Id, state.guardian2Id];
    for (const guardianId of new Set(recipientIds.filter(Boolean).map(Number))) {
      if(activationBlocked.has(guardianId))continue;
      if (['sent','queued','pending','redirected','unconfirmed','unknown'].includes(state.invitations[guardianId]?.status)) continue;
      const link = await deps.guardians.getLink({clientId:client.id,guardianUserId:guardianId});
      if (!link || ![1,true].includes(link.access_enabled)) {
        state.invitations[guardianId] = {status:'blocked',reason:'Guardian access is disabled. Review this contact in the client profile.'};
      } else {
        try {
          state.invitations[guardianId] = {status:'pending',reason:'Invitation delivery is in progress. Check communication history if it stays pending.',attemptedAt:new Date().toISOString()};
          await writeState(client, state, actorId, deps);
          const result = await deps.send({
            agencyId: client.agency_id,
            actorUserId: actorId,
            clientId: client.id,
            guardianUserId: guardianId,
            existingLinkOnly: true,
            paperPacketProcessed: true,
            locale: state.consentReview?.locale || null
          });
          const d = result?.delivery;
          const status = d?.blocked || d?.skipped ? 'blocked' : d?.queued || d?.pendingApproval ? 'queued' : d?.redirected ? 'redirected' : d?.id ? 'sent' : 'unconfirmed';
          state.invitations[guardianId] = {status,communicationId:d?.communicationId || d?.id || null,reason:d?.reason || null,attemptedAt:new Date().toISOString()};
        } catch {
          state.invitations[guardianId] = {status:'failed',reason:'Invitation could not be sent. Review delivery details and retry.',attemptedAt:new Date().toISOString()};
        }
      }
      // Save each recipient result before attempting the next invitation.
      await writeState(client, state, actorId, deps);
    }
    return publicState(state);
}

function overridesHasStatus(deps) {
  return typeof deps?.setLifecycleStatus === 'function' && deps.setLifecycleStatus !== setClientLifecycleStatus;
}

function assertPacketMatch(client, state, vision) {
  const review=state.consentReview;
  const reviewValidVersion = review?.versionId || (review?.legacyPreVersioned === true && review?.legacyAttestation === true);
  if(review?.kind==='human_source_review' && Number(review.documentId)===Number(state.documentId) && Number(review.evaluationId)===Number(vision?.id) && Number(vision?.phi_document_id)===Number(state.documentId) && reviewValidVersion && review.roi?.status==='present' && review.disclosure?.status==='present' && review.denyReviewed===true)return;
  const reasons = vision?.review_reasons;
  const reviewedReplacement = Number(object(client.onboarding_docs_json).paperPacketSource?.documentId) === Number(state.documentId)
    && vision?.status === 'needs_review' && Array.isArray(reasons) && reasons.length === 1 && reasons[0] === 'replacement_packet_requires_review';
  if (!vision || Number(vision.phi_document_id) !== Number(state.documentId) || !(vision.status === 'applied' || reviewedReplacement)
    || !vision.roi_signature_detected || !vision.disclosure_signature_detected) {
    throw fail('The uploaded ROI/disclosure match needs review before processing can finish. Keep the signed paper; no new signatures are requested.');
  }
}

function publicState(state){const {workingDraftEnc,...visible}=state;if(visible.processedAt){visible.invitations={...(visible.invitations||{})};for(const id of [visible.guardian1Id,visible.guardian2Id].filter(Boolean)){if(!visible.invitations[id])visible.invitations[id]=visible.guardianAccessFinalizedAt?{status:'not_sent',reason:'Packet processed. Review the portal invitation before sending.'}:{status:'blocked',reason:'Portal finalization is pending. Review the contact and retry.'};}}return {...visible,...(visible.previousPackets?{previousPackets:visible.previousPackets.map(({workingDraftEnc,...item})=>item)}:{})};}
function readWorkingDraft(client,deps){
 const envelope=paperProcessingState(client).workingDraftEnc;if(!envelope)return null;
 try{const draft=deps.decryptDraft(envelope);return Number(draft.clientId)===Number(client.id)&&Number(draft.agencyId)===Number(client.agency_id)&&Number(draft.schoolId)===Number(client.organization_id)&&Number(draft.documentId)===Number(object(client.onboarding_docs_json).paperPacketSource?.documentId||paperProcessingState(client).documentId)?draft:null;}catch{return null;}
}
async function saveWorkingDraft(client,data,actorId,deps){
 const state={...paperProcessingState(client)};if(Number(data.expectedDraftRevision)!==Number(state.workingDraftRevision||0))throw fail('A newer working draft is already saved. Reload before continuing.',409);if(state.processedAt)throw fail('This packet has already been processed.',409);
 const doc=await deps.documents.findSchoolPaperPacket(client.id,Number(data.documentId));
 const evaluation=await deps.vision(client.id);if(evaluation&&Number(data.evaluationId)!==Number(evaluation.id))throw fail('The packet reading changed. Reload before saving this working draft.',409);
 const current=Number(object(client.onboarding_docs_json).paperPacketSource?.documentId||state.documentId||data.documentId);
 if(!doc||doc.removed_at||!(doc.referral_draft_id||doc.source_referral_draft_id)||Number(doc.client_id)!==Number(client.id)||Number(doc.agency_id)!==Number(client.agency_id)||Number(doc.school_organization_id)!==Number(client.organization_id)||current!==Number(doc.id))throw fail('The packet source changed. Reload the current packet before saving this working draft.',409);
 const snapshot={};for(const key of ['stage','demographics','demographicBaseline','guardianForms','secondNotListed','secondPortalAccount','schoolConfirmed','sharedCustody','insuranceTypeId','insuranceReviewed','humanEvidence','englishAnswers','englishResponsesReviewed','englishReadingSnapshot'])if(data[key]!==undefined)snapshot[key]=data[key];
 if(JSON.stringify(snapshot).length>(snapshot.englishAnswers?64000:24000))throw fail('This working draft is too large. Save the current step instead.');
 if(!state.documentId)state.documentId=Number(doc.id);
 const savedAt=new Date().toISOString();state.workingDraftEnc=deps.encryptDraft({...snapshot,clientId:client.id,agencyId:client.agency_id,schoolId:client.organization_id,documentId:doc.id,evaluationId:evaluation?.id||null,savedAt,savedByUserId:actorId});
 await writeState(client,state,actorId,deps);return {...publicState(state),workingDraftSavedAt:savedAt};
}
const calendar=value=>{const raw=String(value||'');return /^\d{4}-\d{2}-\d{2}$/.test(raw)&&Number.isFinite(Date.parse(raw+'T12:00:00Z'))&&new Date(raw+'T12:00:00Z').toISOString().slice(0,10)===raw?raw:null;};
async function validateHumanEvidence(client,state,vision,evidence,deps,actorId,{allowIncompleteAuthorization=false}={}){
 if(!vision||Number(vision.phi_document_id)!==Number(state.documentId)||Number(evidence.evaluationId)!==Number(vision.id)||Number(evidence.documentId)!==Number(state.documentId)||!['applied','needs_review'].includes(vision.status))throw fail('The packet reading changed. Reopen and review the current source before confirming it.',409);
 if(evidence.sourceViewed!==true||evidence.denyReviewed!==true)throw fail('Review this source PDF, its printed version, and every DENY selection before confirming.');
 const documents = await deps.documents.findSchoolPaperPacketsForClient(client.id);
 const guardians = await deps.guardians.listForClient(client.id);
 const defaults = packetReviewDefaults(client,vision,documents,guardians);
 const versionLabel=String(evidence.versionLabel||'').trim(),locale=evidence.locale || defaults.locale;
 if (!['en','es'].includes(locale)) throw fail('Confirm the language printed on this packet.');
 const version=versionLabel?await deps.versions(client.organization_id,locale,versionLabel):null;
 const allowLegacyPreVersioned = evidence.legacyPreVersioned === true && evidence.legacyAttestation === true;
 if(!version?.id && !allowLegacyPreVersioned)throw fail('The printed packet version could not be matched for this school. Leave it pending and obtain the correct packet.');
 const signatures={};
 for(const key of ['roi','disclosure']) {
   const signature=evidence[key]||{}, hint=defaults[key];
   const evidenceState = normalizeAuthorizationEvidenceState(signature.evidenceState || signature.status);
   if (!evidenceState) throw fail('Record a recognized authorization evidence state for both school ROI and packet consent.');
   if (evidenceState === AUTHORIZATION_EVIDENCE_STATES.UNCERTAIN_SIGNATURE) {
     throw fail('Uncertain signatures cannot be confirmed. Review the source packet or leave authorization pending.');
   }
   if (key === 'roi' && evidenceState === AUTHORIZATION_EVIDENCE_STATES.VERBAL_ACKNOWLEDGMENT) {
     throw fail('Verbal acknowledgment cannot satisfy a signed school ROI requirement.');
   }
   if (key === 'disclosure' && evidenceState === AUTHORIZATION_EVIDENCE_STATES.DECLINED_OPTIONAL_AUTHORIZATION) {
     throw fail('Packet consent/disclosure is a required authorization and cannot be declined as optional.');
   }
   const isVerified = isVerifiedSignatureState(evidenceState);
   if (!allowIncompleteAuthorization && !isVerified) {
     throw fail('Confirm the existing signature for the school ROI and the packet consent bundle. Missing or uncertain signatures stay pending.');
   }
   const signerName=String(signature.signerName || defaults.signerName || '').trim().slice(0,255);
   const page=Number(signature.page || hint.page) || null;
   if (page !== null && (!Number.isInteger(page) || page < 1 || page > 100)) throw fail('The detected source page is invalid. Recheck the packet.');
   if (isVerified) {
     if (signature.signedDate && !calendar(signature.signedDate)) throw fail('Use a valid signed date from the packet.');
     const signedDate=calendar(signature.signedDate) || hint.signedDate;
     if (!signedDate) throw fail('The paper date and submission date are unavailable. Review this packet date.');
     signatures[key]={status:'present',evidenceState,signerName:signerName || null,signedDate,dateSource:signature.signedDate && signature.dateSource !== 'submission' ? 'paper' : hint.dateSource || 'paper',page};
   } else {
     signatures[key]={status:evidenceState,evidenceState,signerName:signerName || null,signedDate:null,dateSource:null,page};
   }
 }
 const roiVerified = isVerifiedSignatureState(signatures.roi.evidenceState);
 const expiresAt = roiVerified && signatures.roi.signedDate ? paperPacketRoiExpiresAtYmd(signatures.roi.signedDate) : null;
 const staff=await deps.staff.listSchoolStaffRosterForClient({clientId:client.id,schoolOrganizationId:client.organization_id,roiExpiresAt:expiresAt});
 if(!staff.length)throw fail('Review the school staff list before confirming the paper release.');
 return {
   kind:'human_source_review',
   roiExpiresAt:expiresAt,
   roiAuthorized:roiVerified,
   disclosureAuthorized:isVerifiedSignatureState(signatures.disclosure.evidenceState),
   versionId: version?.id ? Number(version.id) : null,
   versionLabel: version?.version_label || versionLabel || 'legacy-pre-versioned',
   legacyPreVersioned: !version?.id && allowLegacyPreVersioned,
   legacyAttestation: !version?.id && allowLegacyPreVersioned ? true : false,
   locale,
   sourceViewed:true,
   denyReviewed:true,
   ...signatures,
   staffSelections:staff.map(staffReviewSelection)
 };
}

/** Consent review, paper-date expiry, and explicit staff edits commit as one source-bound operation. */
async function saveReviewedConsent({client,state,data,actorId,deps}){
 const allowIncompleteAuthorization = data.allowIncompleteAuthorization === true;
 if(!allowIncompleteAuthorization && (data.signaturesConfirmed!==true||data.staffRoiConfirmed!==true))throw fail('Review the paper consents, signatures and staff release selections.');
 if(allowIncompleteAuthorization && data.staffRoiConfirmed!==true)throw fail('Review the paper consents, signatures and staff release selections.');
 const atomic=deps.clients===Client,connection=deps.packetConnection;let transaction=false;
 try{
  if(atomic){
   await connection.beginTransaction();transaction=true;
   const [[locked]]=await connection.execute('SELECT agency_id,organization_id,onboarding_docs_json FROM clients WHERE id=? FOR UPDATE',[client.id]);
   const current=object(locked?.onboarding_docs_json),expected=object(client.onboarding_docs_json);
   if(!locked||Number(locked.agency_id)!==Number(client.agency_id)||Number(locked.organization_id)!==Number(client.organization_id)||Number(current.paperPacketSource?.documentId||current.paperProcessing?.documentId)!==Number(state.documentId)||Number(current.paperProcessing?.workingDraftRevision||0)!==Number(expected.paperProcessing?.workingDraftRevision||0))throw fail('The packet source or review changed. Reload before confirming permissions.',409);
   const [[doc]]=await connection.execute("SELECT id FROM client_phi_documents WHERE id=? AND client_id=? AND agency_id=? AND school_organization_id=? AND removed_at IS NULL AND scan_status='clean' FOR UPDATE",[state.documentId,client.id,client.agency_id,client.organization_id]);if(!doc)throw fail('The current source is not ready for review.',409);
   const [[evaluation]]=await connection.execute('SELECT id,phi_document_id FROM client_paper_packet_vision_evals WHERE client_id=? ORDER BY id DESC LIMIT 1 FOR UPDATE',[client.id]);if(Number(evaluation?.id)!==Number(data.evidenceReview?.evaluationId)||Number(evaluation?.phi_document_id)!==Number(state.documentId))throw fail('The packet reading changed. Reopen the current source.',409);
  }
  await sourceDocument(client,state.documentId,deps);
  const vision=await deps.vision(client.id),manual=data.evidenceReview?await validateHumanEvidence(client,state,vision,data.evidenceReview,deps,actorId,{allowIncompleteAuthorization}):null;
  if(!manual)throw fail('Record the printed packet version, source review and signature presence before saving the paper release.');
  const changes=Array.isArray(data.staffChanges)?data.staffChanges:[],allowed=new Set(manual.staffSelections.map(row=>Number(row.schoolStaffUserId))),seen=new Set();
  if(changes.length>allowed.size)throw fail('Review the current school staff list.');
  for(const change of changes){
    const id=Number(change.schoolStaffUserId);
    if(!allowed.has(id)||seen.has(id)||!['packet','limited','roi','roi_docs'].includes(change.nextState))throw fail('A staff selection does not belong to the current school.');
    if(!manual.roiAuthorized && isSchoolRoiGrantState(change.nextState)){
      throw fail('A verified signed ROI is required before granting school-staff access. Missing, uncertain, verbal, or declined ROI cannot authorize school access.');
    }
    seen.add(id);
  }
  const scoped=atomic?{...deps,database:connection}:deps;
  state.consentReview={...manual,documentId:state.documentId,evaluationId:vision.id,reviewedByUserId:actorId,reviewedAt:new Date().toISOString()};
  if (data.remindersAndLocation && typeof data.remindersAndLocation === 'object') {
    const rl = data.remindersAndLocation;
    const pref = ['both', 'email_only', 'sms_only', 'off'].includes(String(rl.reminderPreference || ''))
      ? String(rl.reminderPreference)
      : null;
    state.remindersAndLocation = {
      schoolLocationVerified: Boolean(rl.schoolLocationVerified),
      reminderPreference: pref,
      smsOptInSigned: Boolean(rl.smsOptInSigned),
      reminderPhone: String(rl.reminderPhone || '').trim().slice(0, 64) || null,
      reminderEmail: String(rl.reminderEmail || '').trim().slice(0, 255) || null,
      recordedAt: new Date().toISOString(),
      recordedByUserId: Number(actorId)
    };
  }
  state.completedSteps=[...new Set([...(state.completedSteps||[]),'consents'])];delete state.workingDraftEnc;state.updatedAt=new Date().toISOString();
  // CAS takes the source/revision lock before any permission write. The same
  // transaction rolls this back if any staff update or current roster fails.
  await writeState(client,state,actorId,scoped,manual.roiExpiresAt);
  for(const change of changes)await deps.staff.setAccessState({clientId:client.id,schoolOrganizationId:client.organization_id,schoolStaffUserId:Number(change.schoolStaffUserId),nextState:change.nextState,actorUserId:actorId,...(atomic?{db:connection}:{})});
  if(changes.length){const staff=await deps.staff.listSchoolStaffRosterForClient({clientId:client.id,schoolOrganizationId:client.organization_id,roiExpiresAt:manual.roiExpiresAt,...(atomic?{db:connection}:{})});state.consentReview.staffSelections=staff.map(staffReviewSelection);await writeState(client,state,actorId,scoped,manual.roiExpiresAt);}
  // A reviewed packet supplies a locale only when this account has no explicit one.
  // JSON_SET preserves consent/privacy flags; malformed permission records stay untouched.
  for(const guardianId of [...new Set([state.guardian1Id,state.guardian2Id].filter(Boolean).map(Number))]) {
    await scoped.database.execute(`UPDATE client_guardians SET permissions_json=JSON_SET(COALESCE(permissions_json,JSON_OBJECT()),'$.portalLanguage',?)
      WHERE client_id=? AND guardian_user_id=? AND (permissions_json IS NULL OR JSON_VALID(permissions_json))
      AND JSON_EXTRACT(COALESCE(permissions_json,JSON_OBJECT()),'$.portalLanguage') IS NULL`,[manual.locale,client.id,guardianId]);
  }
  if(transaction)await connection.commit();return publicState(state);
 }catch(error){if(transaction)await connection.rollback();throw error;}
}
function staffReviewSelection(row){return {schoolStaffUserId:Number(row.school_staff_user_id),name:[row.first_name,row.last_name].filter(Boolean).join(' ')||null,state:row.effective_access_state||row.roi_state||row.effective_state||row.access_level||'packet'};}
