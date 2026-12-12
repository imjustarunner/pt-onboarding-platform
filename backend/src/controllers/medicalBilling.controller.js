import { providerStatement } from '../services/treatmentPlanEventMonth.js';
import { noteServiceProviderId } from '../utils/clinicalNoteAttribution.js';
import { withBookedServiceLocation } from '../services/bookedClinicalLocation.service.js';
import { approvedH0004Units, checkH0004Lines } from '../services/h0004ClaimUnits.service.js';
import {encounterDiagnosisSet,recordDocumentDiagnoses} from '../services/clinicalDiagnosisSets.service.js';
import {loadCurrentClinicalDiagnoses} from '../services/currentClinicalDiagnoses.service.js';
import { chartDocumentationContext } from '../services/chartDocumentationContext.service.js';
import { chartPlanSummary } from '../services/clientChartPlanSummary.service.js';
import { readClientClinicalContext, publishProgressDiagnosisChange, publishPresentingProblem, touchClinicalContext } from '../services/clientClinicalContext.service.js';
import ClinicalNoteDraft from '../models/ClinicalNoteDraft.model.js';
import { objectiveTargetReached } from '../../../frontend/src/utils/treatmentGoalAchievement.js';
import { treatmentPlanWritingGuidance } from '../services/treatmentPlanWritingGuidance.service.js';
import { loadTreatmentPlanIntakeContext } from '../services/treatmentPlanIntakeContext.service.js';
import { treatmentPlanPathway } from '../../../frontend/src/utils/treatmentPlanPathway.js';
import { readStaffCareEligibility, requireStaffCareEligibility } from '../services/staffCareEligibility.service.js';
import { normalizeTreatmentPlanDiagnoses } from '../services/treatmentPlanPrecedence.service.js';
import {clinicalServiceRequirements} from '../../../frontend/src/utils/clinicalEncounterRequirements.js';
import { visibleClinicalWork } from '../services/clinicalWorkArchiveRead.service.js';
import {treatmentPlanGoalTimeframes} from '../services/treatmentPlanGoalTimeframes.js';
import {requireTestingEligibility} from '../services/testingEligibility.service.js';
import {assistantBillingAuthorization,assertAssistantBillingCommand} from '../services/assistantBillingCommand.service.js';
import {medicalServiceCatalogRead} from '../services/medicalServiceCatalogRead.service.js';
import { assessmentFirstSource, planIntakeStatus, readPlanIntakeStatus } from '../services/treatmentPlanIntakeStatus.service.js';
import { isReviewedStarterPlan } from '../services/starterTreatmentPlanReview.service.js';
import { collapseClaimAttempts } from '../services/claimFamily.service.js';
import { visitsWithoutClaim } from '../services/chartClaimVisits.service.js';
import { attachClaimReferences } from '../services/clinicalClaimReferences.service.js';
import { getCanonicalFeeSchedule } from '../services/feeSchedule.service.js';
import { priceNewClaimLines } from '../services/newClaimFees.service.js';
import {reconcileNewClaimAfterHours,savedClinicalFunding,assertNoAutomaticProBonoClaim} from '../services/clinicalAfterHours.service.js';
import { listClientDiagnosisAlerts } from '../services/clinicalDiagnosisPolicy.service.js';
import { assertClinicalBillingApproval, clinicalBillingStageFromSummary } from '../services/billingClinicalApproval.service.js';
import { clinicalNoteSnapshotHash, ensureOriginalRevision, appendOriginalSignature, hasPendingRevision, getRevisionSummary, listPendingRevisionWork, appendRevisionAddendum } from '../services/clinicalNoteVersion.service.js';
import { medicalCatalogActiveChoice } from '../services/serviceCodeInventoryPresentation.js';
import { assertConfiguredTestingReferenceCodes } from '../services/testingCatalogClaimGuard.service.js';
import { assertClientDiagnosisPolicy, saveDiagnosisReview } from '../services/clinicalDiagnosisPolicy.service.js';
import { assertClinicalSigner, CLINICAL_SIGNER_ROLES } from '../services/clinicalNoteSigningToken.service.js';
import { getApprovedClinicalContext, assertClinicalVersionSubmission, clinicalVersionReference, approvedVersionBillingBlockers } from '../services/clinicalNoteVersionBilling.service.js';
import { screeningEncounterProposal } from '../services/h0002EncounterDetails.js';
import { logNoteAidChartEvent } from '../services/noteAidChartAudit.service.js';
import { fullProgressNoteRequiresSession, assertActualProgressSessionSnapshot, progressNoteServiceDate } from '../services/clinicalProgressSessionGate.service.js';
import { assertLiveClearinghouseAgency, isSyntheticClearinghouseAgency } from '../services/syntheticClearinghouseGuard.service.js';
import { parseObject } from '../services/supervisedBillingPolicy.service.js';
import { sessionLocationLabel, reviewSnapshotToken, reviewRequestsForDisplay, effectiveServiceDetails, pendingServiceDetails, assertNoUnresolvedChanges, appendReviewRequest, assertSigningLocation, assertServiceDetailsComplete, markSupervisorQueue, synchronizeSupervisorQueue } from '../services/clinicalSupervisorReview.service.js';
import { validateScreeningSignature, validateCurrentScreeningSourceForSignature, completeH0002Screening, loadScreeningSource, H0002_SOURCE } from '../services/h0002ScreeningWorkflow.service.js';
import { clientPrimaryCoverage } from '../services/clientPrimaryCoverage.service.js';
import { providerBillingNpi } from '../services/providerBillingNpi.service.js';
import { assignedNoteLocations } from '../services/assignedNoteLocations.service.js';
import { requireStaffPlanActor } from '../utils/planStaffAccess.js';
import {assertNoSelfPayBalance} from '../services/familyLedger/serviceCharges.js';
import {reserveMedicalServiceUsage,completeMedicalServiceUsage} from '../services/medicalServiceFees.service.js';
import { resolveClaimMdConnection, claimMdConnectionMeta, requireClaimMdTransmission } from '../services/claimMdConnection.service.js';
import { prepareClaimReview } from './claimMdWorkflow.controller.js';
import { assertOriginalTransmissionAllowed } from '../services/claimServiceChanges.service.js';
import { recordClaimEvent, syncClaimMdResponses, asList } from '../services/claimMdWorkflow.service.js';
import { loadRenewalPolicy, renewalStatus, treatmentPlanImportVideoUrl } from '../services/treatmentPlanRenewal.service.js';
import { assertEncounterTreatmentPlanEligibility, loadEncounterTreatmentPlanEligibility } from '../services/treatmentPlanEncounterEligibility.service.js';
import { reviseTreatmentPlanForReview } from '../services/treatmentPlanRevisionReview.service.js';
import { queueSignedObjectiveAchievements } from '../services/treatmentPlanAchievement.service.js';
import { hasSchedulingBillingAccess, schedulingResponseForUser } from '../services/schedulingBillingAccess.service.js';
import Agency from '../models/Agency.model.js';
import { readClientInsurance } from '../services/clientInsurance.service.js';
import { encryptFamilyBilling } from '../services/familyBillingEncryption.service.js';
import { auditBilling } from '../services/familyBillingPolicy.service.js';
import crypto from 'crypto';
import { validationResult } from 'express-validator';
import { logAuditEvent } from '../services/auditEvent.service.js';
import clinicalPool from '../config/clinicalDatabase.js';
import { completedPacketPreparations, intakeDraftChartSummary } from '../services/intakeDraftReview.service.js';
import { queueCommittedClinicalSourceChange } from '../services/assistantClinicalSourceChange.service.js';
import ClinicalSession from '../models/clinical/ClinicalSession.model.js';
import ClinicalNote from '../models/clinical/ClinicalNote.model.js';
import ClinicalClaim from '../models/clinical/ClinicalClaim.model.js';
import ClinicalTreatmentPlan from '../models/clinical/ClinicalTreatmentPlan.model.js';
import ClinicalTreatmentObjectiveRating, {
  computeProgressLabel
} from '../models/clinical/ClinicalTreatmentObjectiveRating.model.js';
import {
  upsertClinicalDiagnosis,
  mayPublishChartDiagnoses,
  getPrimaryClinicalDiagnosis,
  attachDiagnosisToTreatmentPlan,
  attachDiagnosisToClinicalNote
} from '../services/clinicalDiagnosisAttach.service.js';
import {
  evaluateClaimReadiness,
  resolveClaimDiagnosisCodes,
  resolveClaimDateOfService
} from '../services/clinicalClaimReadiness.service.js';
import AgencyClaimMdCredentials from '../models/AgencyClaimMdCredentials.model.js';
import ClinicalEligibilityService from '../services/clinicalEligibility.service.js';
import { collectChartScope } from '../utils/noteAidClientAgency.js';
import { getMedicalBillingFlags } from '../services/medicalBillingFlags.service.js';
import { maybeEncryptNotePayload, maybeDecryptNotePayload } from '../services/clinicalNoteCrypto.service.js';
import { encryptChatText, isChatEncryptionConfigured } from '../services/chatEncryption.service.js';
import {clinicalNoteSignatureView} from '../services/clinicalNoteSignatureView.service.js';
import {clinicalSignatureEvidence} from '../utils/clinicalSignatureEvidence.js';
import {
  uploadClaims,
  fetchEraList
} from '../services/claimMd.service.js';
import pool from '../config/database.js';
import { recordSignedTermination, validateTermination, validateTerminationContent } from '../services/noteAidTermination.service.js';
import NoteAidWorkQueueItem from '../models/NoteAidWorkQueueItem.model.js';

import AgencyMedicalServiceCode from '../models/AgencyMedicalServiceCode.model.js';
import AgencyServiceLocation from '../models/AgencyServiceLocation.model.js';
import OfficeLocation from '../models/OfficeLocation.model.js';
import OrganizationAffiliation from '../models/OrganizationAffiliation.model.js';
import ClinicalInterventionCatalog from '../models/ClinicalInterventionCatalog.model.js';
import ActivityLogService from '../services/activityLog.service.js';
import {
  buildMedicaid8MinuteBands,
  resolveWithOverflowChain,
  ruleFromMedicalServiceCodeRow
} from '../services/serviceCodeUnits.service.js';
import {
  getMedicalBillingReportCatalogWithAvailability as getBillingReportCatalog,
  runMedicalBillingReport as executeBillingReport
} from '../services/medicalBillingReports.service.js';
import { listBillingEncountersForClient } from '../services/billingReportIngest.service.js';
import SupervisorAssignment from '../models/SupervisorAssignment.model.js';
import { resolveDocumentationPolicy, resolveNoteDocumentationPolicy, isNonBillableDocument, normalizeNoteType, requiredDocumentReviewTypes, hasCurrentSupervisorCosign, hasClinicalAmendments, documentReviewRequirement } from '../services/supervisedBillingPolicy.service.js';
import { loadReviewDocument, formatNoteEntriesForExport } from '../services/clinicalReviewDocument.service.js';
import { assertNarrivaRiskBeforeSignature } from '../services/narrivaRiskAssessment.service.js';
import { assertNoPendingClinicalServiceChange } from '../utils/clinicalServiceChangePolicy.js';

async function createIntakePlanTodo(note) {
  try {
    const { queueIntakeTreatmentPlan } = await import('../services/intakeTreatmentPlanWork.service.js');
    return await queueIntakeTreatmentPlan(note);
  } catch {
    console.warn('[signClinicalNote] Initial treatment-plan task will be retried through My Work.');
    return null;
  }
}

async function completeNoteAidSigningWorkflow(note) {
  await recordSignedTermination(note);
  const meta = typeof note.metadata_json === 'string' ? JSON.parse(note.metadata_json) : note.metadata_json || {};
  if (String(note.note_type).toUpperCase() === 'TERMINATION' || meta.treatmentRecommendation !== 'terminate') return null;
  if (!['now', 'after_progress', 'later'].includes(meta.terminationNextStep)) return null;
  const key = String(meta.terminationTodoKey || `termination_after_note_${note.id}`);
  const existing = await NoteAidWorkQueueItem.findByClientKeyForUser({ clientKey: key, userId: note.created_by_user_id });
  if (existing) {
    if (Number(existing.clientId) !== Number(note.client_id) || Number(existing.agencyId) !== Number(note.agency_id) || existing.noteKind !== 'termination') {
      throw new Error('The termination to-do does not match this client and agency.');
    }
    return existing;
  }
  const [clients] = await pool.execute('SELECT full_name FROM clients WHERE id = ?', [note.client_id]);
  const [items] = await NoteAidWorkQueueItem.appendForUser(note.created_by_user_id, [{
    id: key, agencyId: note.agency_id, clientId: note.client_id,
    clientName: clients[0]?.full_name || '',
    noteKind: 'termination', action: 'Review and complete termination note',
    date: meta.dateOfService || new Date().toISOString().slice(0, 10), status: 'not_started'
  }]);
  return items;
}
function parseIntValue(v) {
  const n = Number(v);
  return Number.isInteger(n) && n > 0 ? n : null;
}

function contentHash(text) {
  return crypto.createHash('sha256').update(String(text || ''), 'utf8').digest('hex');
}

function formatAttestationClock(iso) {
  try {
    const d = new Date(iso);
    if (!Number.isFinite(d.getTime())) return String(iso || '');
    return new Intl.DateTimeFormat('en-US',{timeZone:'America/Denver',month:'short',day:'numeric',year:'numeric',hour:'numeric',minute:'2-digit',hour12:true,timeZoneName:'short'}).format(d);
  } catch {
    return String(iso || '');
  }
}

function isProgressClinicalNote(note, meta = {}) {
  const blob = [
    note?.note_type,
    note?.title,
    meta?.noteType,
    meta?.toolId,
    meta?.aidId,
    meta?.selectedAidId
  ].map((v) => String(v || '').toLowerCase()).join(' ');
  if (/treatment\s*plan/.test(blob)) return false;
  return /progress/.test(blob) || /soap/.test(blob) || /cs.?note/.test(blob);
}

function treatmentPlanAgeDays(plan) {
  const raw = plan?.effective_date || plan?.effectiveDate || plan?.updated_at || plan?.created_at;
  if (!raw) return null;
  const t = new Date(raw).getTime();
  if (!Number.isFinite(t)) return null;
  return Math.floor((Date.now() - t) / 86400000);
}

async function loadTreatmentPlanMaxAgeDays(agencyId) {
  const aid = Number(agencyId || 0);
  if (!aid) return 90;
  try {
    const [rows] = await pool.execute(
      `SELECT treatment_plan_max_age_days FROM agencies WHERE id = ? LIMIT 1`,
      [aid]
    );
    const n = Number(rows?.[0]?.treatment_plan_max_age_days);
    return Number.isFinite(n) && n > 0 ? n : 90;
  } catch (e) {
    if (e?.code === 'ER_BAD_FIELD_ERROR') return 90;
    throw e;
  }
}

async function listNoteAddenda(noteId) {
  try {
    const [rows] = await clinicalPool.execute(
      `SELECT id, clinical_note_id, agency_id, client_id, body, created_by_user_id, created_at, entry_kind, entry_reason, author_signed_at
       FROM clinical_note_addenda
       WHERE clinical_note_id = ?
       ORDER BY created_at ASC, id ASC`,
      [noteId]
    );
    return (rows || []).map(row => ({...row,body:maybeDecryptNotePayload(row.body)}));
  } catch (e) {
    if (e?.code === 'ER_NO_SUCH_TABLE') return [];
    throw e;
  }
}

async function insertBillingAmendment({
  sessionId = null,
  noteId = null,
  agencyId,
  userId,
  fieldKey,
  fromValue,
  toValue,
  reason = null
}) {
  try {
    await clinicalPool.execute(
      `INSERT INTO clinical_billing_amendments
         (clinical_session_id, clinical_note_id, agency_id, changed_by_user_id, field_key, from_value, to_value, reason)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        sessionId || null,
        noteId || null,
        agencyId,
        userId,
        String(fieldKey || '').slice(0, 64),
        fromValue != null ? String(fromValue).slice(0, 500) : null,
        toValue != null ? String(toValue).slice(0, 500) : null,
        reason ? String(reason).slice(0, 500) : null
      ]
    );
  } catch (e) {
    if (e?.code !== 'ER_NO_SUCH_TABLE') throw e;
  }
}

/**
 * Pending clinical cosign for chart display.
 * A leftover signoff row is not enough — the provider must currently have a
 * different person as their clinical supervisor.
 */
async function mapPendingSupervisorCosign(notes = []) {
  const list = Array.isArray(notes) ? notes : [];
  const ids = [...new Set(list.map((n) => Number(n?.id)).filter((n) => Number.isInteger(n) && n > 0))];
  const map = new Map();
  if (!ids.length) return map;
  let signoffRows = [];
  try {
    const [rows] = await pool.execute(
      `SELECT clinical_note_id, provider_user_id, supervisor_user_id
       FROM clinical_note_signoffs
       WHERE status = 'awaiting_supervisor'
         AND clinical_note_id IN (${ids.map(() => '?').join(',')})`,
      ids
    );
    signoffRows = rows || [];
  } catch {
    return map;
  }
  const pendingByNote = new Set();
  for (const r of signoffRows) {
    const supervisorId = Number(r.supervisor_user_id || 0);
    const providerId = Number(r.provider_user_id || 0);
    if (supervisorId > 0 && supervisorId !== providerId) {
      pendingByNote.add(Number(r.clinical_note_id));
    }
  }
  const needsCosignByProvider = new Map();
  for (const n of list) {
    const noteId = Number(n.id);
    if (!pendingByNote.has(noteId)) {
      map.set(noteId, false);
      continue;
    }
    const uid = Number(n.covering_rendered_by_user_id || n.created_by_user_id || n.provider_signed_by_user_id || 0);
    const agencyId = Number(n.agency_id || 0);
    const key = `${uid}:${agencyId}`;
    if (!needsCosignByProvider.has(key)) {
      let needs = false;
      if (uid && agencyId) {
        try {
          const assignments = await SupervisorAssignment.findBySupervisee(uid, agencyId);
          needs = !!SupervisorAssignment.pickClinicalCosignSupervisor(assignments, uid);
        } catch {
          needs = false;
        }
      }
      needsCosignByProvider.set(key, needs);
    }
    map.set(noteId, !!needsCosignByProvider.get(key));
  }
  return map;
}

async function loadAgencyFlags(agencyId) {
  const [rows] = await pool.execute('SELECT id, feature_flags FROM agencies WHERE id = ?', [agencyId]);
  return rows?.[0] || null;
}

export const getMedicalBillingStatus = async (req, res, next) => {
  try {
    const agencyId = parseIntValue(req.query.agencyId || req.params.agencyId);
    if (!agencyId) return res.status(400).json({ error: { message: 'agencyId is required' } });
    await ClinicalEligibilityService.ensureAgencyAccess({ reqUser: req.user, agencyId });
    const agency = await loadAgencyFlags(agencyId);
    const flags = getMedicalBillingFlags(agency);
    const claimMd = flags.claimMdEnabled && await hasSchedulingBillingAccess(req.user, agencyId) ? await claimMdConnectionMeta(agencyId) : { configured: false };
    return res.json({ flags, claimMd });
  } catch (e) {
    next(e);
  }
};

async function verifyNarrivaPlanEditor(req, agencyId, clientId, planId = null) {
  assertClinicalSigner(req.user);
  const { clientAccess } = await import('../services/safetyPlans/access.js');
  const client = await clientAccess(req.user,clientId,{write:!['admin','super_admin'].includes(req.user.role)});
  if (Number(client.agency_id) !== agencyId || (req.user.scopedAgencyId && Number(req.user.scopedAgencyId) !== agencyId)) {
    throw Object.assign(new Error('Access to this treatment plan’s agency is required.'),{status:403});
  }
  if (!planId) return null;
  const plan = await ClinicalTreatmentPlan.findById(planId);
  if (!plan || Number(plan.agency_id)!==agencyId || Number(plan.client_id)!==clientId) {
    throw Object.assign(new Error('Treatment plan not found.'),{status:404});
  }
  const { getTreatmentPlanApproval } = await import('../services/treatmentPlanApproval.service.js');
  if (plan.status!=='draft' || (await getTreatmentPlanApproval(plan)).providerApproved) {
    throw Object.assign(new Error('This version is in review or finalized. Open the treatment plan updater to prepare a revision.'),{status:409});
  }
  return plan;
}

export async function saveNarrivaChartDraft(req,res,next) {
  try {
    const agencyId=parseIntValue(req.body.agencyId), clientId=parseIntValue(req.body.clientId), planId=parseIntValue(req.params.planId);
    const revision=req.body.revision;
    if (!agencyId || !clientId || !planId || !Number.isSafeInteger(revision) || revision<0) {
      return res.status(400).json({error:{message:'Open the current chart draft before saving.'}});
    }
    await verifyNarrivaPlanEditor(req,agencyId,clientId);
    const { normalizeNarrivaPlanDraft }=await import('../services/narrivaPlanDraft.service.js');
    const { saveChartRecord }=await import('../services/clientChartImport.service.js');
    const { withHistoricalImportLock }=await import('../services/ehrHistoricalImportLock.service.js');
    const draft=normalizeNarrivaPlanDraft(req.body.draft);
    const result=await withHistoricalImportLock(agencyId,clientId,'plan',async()=>{
      await verifyNarrivaPlanEditor(req,agencyId,clientId,planId);
      return saveChartRecord({agencyId,clientId},`plan_edit_${planId}`,0,draft,req.user.id,revision);
    });
    await logNoteAidChartEvent(req,{clientId,agencyId,action:'treatment_plan_saved',metadata:{treatmentPlanId:planId,draftRevision:result.revision}});
    return res.set('Cache-Control','no-store').json(result);
  } catch(error) { next(error); }
}

export async function proposeNarrivaChartDraft(req,res,next) {
  try {
    const agencyId=parseIntValue(req.body.agencyId),clientId=parseIntValue(req.body.clientId);
    if (!agencyId || !clientId) return res.status(400).json({error:{message:'Choose a client chart first.'}});
    const planId=parseIntValue(req.body.planId);
    if(req.body.chartDraft===true && !planId) return res.status(400).json({error:{message:'Open a chart draft before requesting suggestions.'}});
    // Workspace revisions produce suggestions from an existing signed plan without editing it.
    await verifyNarrivaPlanEditor(req,agencyId,clientId,req.body.chartDraft===true?planId:null);
    const { suggestNarrivaPlanDraft }=await import('../services/narrivaPlanDraft.service.js');
    const sourceId = parseIntValue(req.body.sourceIntakeNoteId);
    const chartIntake = sourceId ? null : await loadTreatmentPlanIntakeContext({agencyId,clientId});
    const intakeEvidence = sourceId ? await (await import('../services/intakeTreatmentPlanWork.service.js'))
      .intakeEvidenceForPlan({ noteId: sourceId, agencyId, clientId, userId: req.user.id }) : chartIntake?.evidence || '';
    const action = ['add_goal', 'add_objective', 'update_goal', 'update_objective', 'rewrite_plan'].includes(req.body.action) ? req.body.action : '';
    if (action && action !== 'rewrite_plan' && !String(req.body.revisionInstructions || '').trim()) {
      return res.status(400).json({ error: { message: 'Describe exactly what Narriva should add or change.' } });
    }
    const { getNoteAidToolById } = await import('../config/noteAidTools.js');
    const { applyNarrivaWritingGuidance } = await import('../services/narrivaPlatformSettings.service.js');
    const { getKnowledgeBaseContext } = await import('../services/clinicalKnowledgeBase.service.js');
    const care = await readStaffCareEligibility(req.user.id, agencyId);
    const credentialTier = care.credentialTier;
    const agency = await Agency.findById(agencyId);
    const pathway = treatmentPlanPathway({ selected: req.body.draft?.planAidId || '', credentialTier, organizationSlug: agency?.slug });
    const tool = getNoteAidToolById(pathway.toolId);
    const [guidance, examples] = await Promise.all([
      applyNarrivaWritingGuidance({ prompt: tool.systemPrompt, toolId: tool.id }),
      getKnowledgeBaseContext({
        query: 'treatment plan goals measurable objectives baseline target interventions discharge criteria',
        folders: tool.kbFolders,
        prioritizeStyleDocs: true,
        maxChars: 6000
      }).catch(() => '')
    ]);
    const writingGuidance = examples
      ? [guidance.prompt, 'Plan-writing reference examples for style and structure only:', examples].join('\n\n')
      : guidance.prompt;
    const proposal=await suggestNarrivaPlanDraft({
      intakeEvidence, action, writingGuidance,
      input:req.body.draft, includeOther:req.body.includeOther===true, completePlan:req.body.completePlan===true,
      revision: typeof req.body.revisionInstructions === 'string' ? req.body.revisionInstructions.slice(0,4000) : ''
    });
    const sources = [
      ...(intakeEvidence ? [chartIntake?.sourceImportedIntakeId ? 'Finalized imported intake' : 'Signed clinical intake'] : []),
      ...(String(req.body.draft.presentingProblem || '').trim() ? ['Presenting concerns in this plan'] : []),
      ...(req.body.draft.goals.some(goal => String(goal.goalText || '').trim()
        || goal.objectives.some(objective => String(objective.objectiveText || '').trim())) ? ['Existing goals or objectives'] : []),
      ...(action === 'rewrite_plan' && req.body.draft.diagnoses?.length ? ['Diagnosis documented in the plan'] : []),
      ...(examples ? ['Plan-writing examples for style and structure'] : []),
      ...(String(req.body.revisionInstructions || '').trim() ? ['Your revision instructions'] : [])
    ];
    return res.set('Cache-Control','no-store').json({proposal,sources});
  } catch(error) { next(error); }
}

export async function getTreatmentPlanAuthoringContext(req, res, next) {
  try {
    const agencyId = parseIntValue(req.query.agencyId), clientId = parseIntValue(req.query.clientId);
    if (!agencyId || !clientId) return res.status(400).json({ error: { message: 'Choose a client chart first.' } });
    await verifyNarrivaPlanEditor(req, agencyId, clientId);
    const [intakeStatus, context] = await Promise.all([
      readPlanIntakeStatus({ agencyId, clientId }), readClientClinicalContext({ agencyId, clientId })
    ]);
    const current=await loadCurrentClinicalDiagnoses({agencyId,clientId},{chartDiagnoses:context.diagnoses,chartContext:context});
    return res.set('Cache-Control', 'no-store').json({ intakeStatus, presentingProblem: context.presentingProblem, diagnoses: current.diagnoses, diagnosesExplicitlySet: context.diagnosesExplicitlySet });
  } catch (error) { next(error); }
}

export async function proposePlanDiagnosisJustification(req, res, next) {
  try {
    const agencyId = parseIntValue(req.body.agencyId), clientId = parseIntValue(req.body.clientId);
    if (!agencyId || !clientId) return res.status(400).json({ error: { message: 'Choose a client chart first.' } });
    await verifyNarrivaPlanEditor(req, agencyId, clientId);
    const { narrivaFeatures } = await import('../services/narrivaReview.service.js');
    if (!(await narrivaFeatures(agencyId)).writing) {
      return res.status(403).json({error:{message:'Narriva writing is disabled for this workspace.'}});
    }
    const { draftPlanDiagnosisJustification } = await import('../services/planDiagnosisJustification.service.js');
    const { clientAccess } = await import('../services/safetyPlans/access.js');
    const client = await clientAccess(req.user, clientId);
    const draft = await draftPlanDiagnosisJustification({ input:req.body, client, user:req.user });
    await logNoteAidChartEvent(req, { clientId, agencyId, action:req.route?.path === '/intakes/diagnosis-justification' ? 'intake_diagnosis_justification_drafted' : 'treatment_plan_diagnosis_justification_drafted',
      metadata: { code:draft.code, source:draft.source, supportedFactCount:draft.evidence.length } });
    return res.set('Cache-Control','no-store').json(draft);
  } catch (error) { next(error); }
}

/** Load a single treatment plan (goals/objectives) for Documentation Hub draft editor. */
export const getTreatmentPlanById = async (req, res, next) => {
  try {
    const planId = parseIntValue(req.params.planId);
    const agencyId = parseIntValue(req.query.agencyId);
    const clientId = parseIntValue(req.query.clientId);
    if (!planId || !agencyId || !clientId) {
      return res.status(400).json({ error: { message: 'planId, agencyId, and clientId are required' } });
    }
    await ClinicalEligibilityService.ensureAgencyAccess({ reqUser: req.user, agencyId });
    const plan = await ClinicalTreatmentPlan.findById(planId);
    if (!plan || Number(plan.agency_id) !== agencyId || Number(plan.client_id) !== clientId) {
      return res.status(404).json({ error: { message: 'Treatment plan not found' } });
    }
    if (String(plan.source_tool_id || '').startsWith('client_records_import:')) {
      const { readChartRecord } = await import('../services/clientChartImport.service.js');
      plan.recordsImportSource = (await readChartRecord({ agencyId,clientId }, `plan_source_${plan.id}`, 0)).value;
    }
    if (plan.status==='draft') {
      const { clientAccess }=await import('../services/safetyPlans/access.js');
      const editorClient=await clientAccess(req.user,clientId).catch(error=>{
        if (error.status === 403 || error.status === 404) return null;
        throw error;
      });
      // The encrypted working copy belongs to the chart's owning practice.
      // Existing agency-level readers retain the plan snapshot they could read before.
      if (Number(editorClient?.agency_id)===agencyId) {
        const { readChartRecord }=await import('../services/clientChartRecordRead.service.js');
        const { getTreatmentPlanApproval }=await import('../services/treatmentPlanApproval.service.js');
        const { providerApproved, providerSignedAt, supervisorRequired, supervisorUserId, changesRequested } = await getTreatmentPlanApproval(plan);
        Object.assign(plan, { providerApproved, providerSignedAt, supervisorRequired, supervisorUserId, changesRequested });
        plan.chartDraft=await readChartRecord({agencyId,clientId},`plan_edit_${planId}`,0);
        const source = plan.recordsImportSource;
        if (source?.text && !plan.providerApproved && !source.parsed?.dateReview) {
          const {parseTreatmentPlanText} = await import('../services/treatmentPlanImport.service.js');
          const parsed = parseTreatmentPlanText(source.text, {preserveGrouping:true});
          source.parsed = {...source.parsed, dateReview:parsed.dateReview, effectiveDate:parsed.effectiveDate};
          if (!plan.chartDraft.value) {
            for (const goal of plan.goals || []) {
              const original = parsed.goals.find(item => item.goalText === goal.goal_text);
              for (const obj of goal.objectives || []) {
                const matches = original?.objectives.filter(item => item.objectiveText === obj.objective_text);
                if (!obj.projected_completion && matches?.length === 1) obj.projected_completion = matches[0].projectedCompletion || null;
              }
            }
          }
        }
        if (plan.recordsImportSource && !plan.providerApproved && !plan.chartDraft.value) {
          const { applyImportedPlanRatingReview } = await import('../services/clientClinicalRecordsImport.service.js');
          applyImportedPlanRatingReview(plan, plan.recordsImportSource);
        }
      }
    }
    // An update is a separate, author-owned draft. Resume that saved working
    // revision instead of opening the approved parent's original frequency.
    if (plan.status !== 'draft' && Number(plan.created_by_user_id) === Number(req.user.id)) {
      const { clientAccess } = await import('../services/safetyPlans/access.js');
      const editorClient = await clientAccess(req.user, clientId).catch(error => {
        if (error.status === 403 || error.status === 404) return null;
        throw error;
      });
      if (Number(editorClient?.agency_id) === agencyId) {
        const [[pending]] = await clinicalPool.execute(`SELECT id FROM clinical_treatment_plans
          WHERE agency_id=? AND client_id=? AND created_by_user_id=? AND status='draft' AND source_tool_id=?
          ORDER BY updated_at DESC,id DESC LIMIT 1`, [agencyId,clientId,req.user.id,`note_aid_revision:${plan.id}`]);
        if (pending) {
          const working = await ClinicalTreatmentPlan.findById(pending.id);
          const { getTreatmentPlanApproval } = await import('../services/treatmentPlanApproval.service.js');
          if (working && Number(working.agency_id)===agencyId && Number(working.client_id)===clientId
              && working.status==='draft' && working.source_tool_id===`note_aid_revision:${plan.id}`
              && Number(working.created_by_user_id)===Number(req.user.id) && !(await getTreatmentPlanApproval(working)).providerApproved) {
            const { readChartRecord } = await import('../services/clientChartRecordRead.service.js');
            working.chartDraft = await readChartRecord({agencyId,clientId},`plan_edit_${working.id}`,0);
            plan.workingRevision = working;
          }
        }
      }
    }
    await logNoteAidChartEvent(req, { clientId, agencyId, action: 'clinical_treatment_plan_viewed', metadata: { treatmentPlanId: plan.id } });
    return res.json({ plan });
  } catch (e) {
    next(e);
  }
};

/** Save structured treatment plan + optional note payload to chart (requires clinicalChartEnabled). */
export const saveTreatmentPlanToChart = async (req, res, next) => {
  if (req.body.narrivaChartDraft!==true) return saveTreatmentPlanRequest(req,res,next);
  try {
    const agencyId=parseIntValue(req.body.agencyId),clientId=parseIntValue(req.body.clientId);
    if (!agencyId || !clientId) return res.status(400).json({error:{message:'Choose a client chart first.'}});
    await verifyNarrivaPlanEditor(req,agencyId,clientId);
    const { withHistoricalImportLock }=await import('../services/ehrHistoricalImportLock.service.js');
    return await withHistoricalImportLock(agencyId,clientId,'plan',()=>saveTreatmentPlanRequest(req,res,next));
  } catch(error) { next(error); }
};

async function recordSignedTreatmentPlanReviewSafely(plan, contentHash, draft) {
  try {
    const { recordTreatmentPlanReview } = await import('../services/narrivaTreatmentPlanReview.service.js');
    await recordTreatmentPlanReview(plan, contentHash, draft);
  } catch (error) {
    console.warn('[treatment-plan] Documentation review could not be saved', error.code || 'unavailable');
  }
}

async function saveTreatmentPlanRequest(req,res,next) {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ error: { message: 'Validation failed', details: errors.array() } });
    }
    const agencyId = parseIntValue(req.body.agencyId);
    const clientId = parseIntValue(req.body.clientId);
    const sessionId = parseIntValue(req.body.clinicalSessionId);
    if (!agencyId || !clientId) {
      return res.status(400).json({ error: { message: 'agencyId and clientId are required' } });
    }
    await ClinicalEligibilityService.ensureAgencyAccess({ reqUser: req.user, agencyId });

    if (req.body.recordsImport != null) {
      const { clientAccess } = await import('../services/safetyPlans/access.js');
      const client = await clientAccess(req.user, clientId, { write: !['admin','super_admin'].includes(req.user.role) });
      if (Number(client.agency_id) !== agencyId) return res.status(403).json({ error: { message: 'Client not found in this agency.' } });
      const { importRecordsTreatmentPlan } = await import('../services/clientClinicalRecordsImport.service.js');
      const result = await importRecordsTreatmentPlan({ agencyId, clientId, actorId: req.user.id, input: req.body });
      await logNoteAidChartEvent(req, { clientId, agencyId, action: 'treatment_plan_saved', metadata: { planId: result.plan?.id, recordsImport: true, reused: result.reused } });
      return res.set('Cache-Control','no-store').status(result.reused ? 200 : 201).json(result);
    }
    if (req.body.historicalImport != null) {
      const { importHistoricalPlan } = await import('../services/ehrHistoricalPlanImport.service.js');
      const result = await importHistoricalPlan({ user: req.user, agencyId, clientId, input: req.body });
      await logNoteAidChartEvent(req, { clientId, agencyId, action: 'treatment_plan_saved', metadata: { planId: result.plan?.id, historicalImport: true, reused: result.reused } });
      return res.status(result.reused ? 200 : 201).json(result);
    }

    const requestedStatus = String(req.body.status || 'active').trim().toLowerCase();
    const finalizeRequested = req.body.finalize === true || req.body.finalize === 1
      || requestedStatus === 'active' || requestedStatus === 'final';
    const chartDraftPlanId = req.body.narrivaChartDraft===true ? parseIntValue(req.body.chartDraftPlanId) : null;
    let importedChartDraft = false;
    if (req.body.narrivaChartDraft===true) {
      if (!chartDraftPlanId || !finalizeRequested) return res.status(400).json({error:{message:'Open the saved draft before preparing this version for review.'}});
      const sourcePlan = await verifyNarrivaPlanEditor(req,agencyId,clientId,chartDraftPlanId);
      const { normalizeNarrivaPlanDraft }=await import('../services/narrivaPlanDraft.service.js');
      const { readChartRecord }=await import('../services/clientChartRecordRead.service.js');
      const saved=await readChartRecord({agencyId,clientId},`plan_edit_${chartDraftPlanId}`,0);
      if (req.body.draftRevision!==saved.revision || !saved.value) {
        return res.status(409).json({error:{message:'The draft changed. Reopen the treatment plan before finalizing.'}});
      }
      if (sessionId || req.body.officeEventId || req.body.clinicalNoteId) {
        return res.status(400).json({error:{message:'A chart treatment plan draft is prepared without a billing or appointment link.'}});
      }
      importedChartDraft = String(sourcePlan.source_tool_id || '').startsWith('client_records_import:');
      const normalized = normalizeNarrivaPlanDraft(saved.value, {
        finalize: true,
        importedReview: importedChartDraft
      });
      const primary=normalized.diagnoses.find(d=>d.isPrimary) || normalized.diagnoses[0];
      Object.assign(req.body, normalized,{sourceToolId:'narriva_chart_plan',primaryDiagnosisId:null,
        icd10Code:primary?.icd10Code || null,diagnosisDescription:primary?.description || null});
    }
    if((req.body.narrivaRevision === true || req.body.planAuthoring === true) && finalizeRequested && !chartDraftPlanId) {
      await verifyNarrivaPlanEditor(req,agencyId,clientId);
      const { normalizeNarrivaPlanDraft }=await import('../services/narrivaPlanDraft.service.js');
      Object.assign(req.body,normalizeNarrivaPlanDraft(req.body,{finalize:true}));
    }
    const sourceDraftPlanId = parseIntValue(req.body.sourceDraftPlanId);
    const sourceIntakeNoteId = finalizeRequested ? parseIntValue(req.body.sourceIntakeNoteId) : null;
    if (sourceIntakeNoteId) {
      const { intakePlanSource, loadIntakePlanSourceNote } = await import('../services/intakeTreatmentPlanWork.service.js');
      const source = await loadIntakePlanSourceNote({ noteId: sourceIntakeNoteId, agencyId, clientId, userId: req.user.id });
      if (!intakePlanSource(source)) {
        return res.status(409).json({ error: { code: 'intake_not_finalized', message: 'Reopen the treatment plan from the signed intake in My Work.' } });
      }
    }
    if (sourceDraftPlanId) {
      assertClinicalSigner(req.user);
      const { clientAccess } = await import('../services/safetyPlans/access.js');
      const client = await clientAccess(req.user, clientId, {write: !['admin','super_admin'].includes(req.user.role)});
      if (Number(client.agency_id) !== agencyId) return res.status(403).json({error:{message:'Client not found in this agency.'}});
    }
    if (finalizeRequested && (sourceDraftPlanId || importedChartDraft)) {
      const {readChartRecord} = await import('../services/clientChartRecordRead.service.js');
      const source = await readChartRecord({agencyId,clientId}, 'plan_source_' + (chartDraftPlanId || sourceDraftPlanId), 0);
      if (source.value?.text) {
        const {parseTreatmentPlanText} = await import('../services/treatmentPlanImport.service.js');
        const {dateReview} = parseTreatmentPlanText(source.value.text, {preserveGrouping:true});
        const targets = (req.body.goals || []).flatMap(goal=>goal.objectives || []);
        const unresolved = dateReview.objectiveConflicts.some(conflict => targets.some(obj =>
          obj.objectiveText === conflict.objectiveText && (!obj.projectedCompletion || obj.projectedCompletion < req.body.effectiveDate)));
        if (unresolved || (dateReview.warnings.length && (!req.body.effectiveDate || req.body.reviewedSourceEffectiveDate !== req.body.effectiveDate)))
          return res.status(422).json({error:{message:'Review the conflicting source dates and confirm the effective date and objective targets before signing.'}});
      }
    }
    const assessmentFirst = req.body.assessmentFirst === true;
    if (assessmentFirst && finalizeRequested && !chartDraftPlanId && req.body.planAuthoring !== true && req.body.narrivaRevision !== true) {
      return res.status(400).json({ error: { message: 'Open the clinical treatment plan editor to review an assessment-first plan.' } });
    }
    if (finalizeRequested && !assessmentFirst && !sourceIntakeNoteId && !isReviewedStarterPlan(req.body)) {
      const intakeStatus = await readPlanIntakeStatus({ agencyId, clientId });
      if (intakeStatus !== 'signed' && intakeStatus !== 'imported_available') {
        const message = intakeStatus === 'draft'
          ? 'An intake draft is on file. Review it or choose Continue before the intake is signed in this treatment plan.'
          : 'No signed intake is on file. Choose Continue before the intake is signed in this treatment plan.';
        return res.status(409).json({ error: { message, code: 'PLAN_INTAKE_REVIEW', intakeStatus } });
      }
    }
    if (assessmentFirst && (sessionId || req.body.officeEventId || req.body.clinicalNoteId)) {
      return res.status(400).json({ error: { message: 'Save an assessment-first treatment plan in the chart without a billing encounter.' } });
    }
    if (assessmentFirst && !chartDraftPlanId) await verifyNarrivaPlanEditor(req, agencyId, clientId);

    const goals = treatmentPlanGoalTimeframes(Array.isArray(req.body.goals) ? req.body.goals : [],{finalize:finalizeRequested,effectiveDate:req.body.effectiveDate||req.body.effective_date});

    let clinicalSessionId = sessionId;
    if (!clinicalSessionId && parseIntValue(req.body.officeEventId)) {
      const session = await ClinicalSession.upsert({
        agencyId,
        clientId,
        officeEventId: parseIntValue(req.body.officeEventId),
        providerUserId: req.user.id,
        createdByUserId: req.user.id
      });
      clinicalSessionId = session?.id || null;
    }


    const planDxList = normalizeTreatmentPlanDiagnoses(req.body.diagnoses);
    const planMonth = String(req.body.effectiveDate || req.body.effective_date || '').slice(0,7);
    if (planDxList.some(row => row.stressorEventMonth && (!/^\d{4}-(0[1-9]|1[0-2])$/.test(row.stressorEventMonth) || (planMonth && row.stressorEventMonth > planMonth)))) {
      return res.status(400).json({error:{message:'Choose a valid precipitating month and year on or before the plan date.'}});
    }
    let primaryDiagnosisId = parseIntValue(req.body.primaryDiagnosisId);
    let diagnosticJustification = String(req.body.diagnosticJustification || '').trim() || null;
    if (planDxList.length === 1 && !planDxList[0].justification && diagnosticJustification) {
      planDxList[0].justification = diagnosticJustification;
    }
    const sessionAttached = !!clinicalSessionId || !!parseIntValue(req.body.officeEventId);

    if (assessmentFirst && planDxList.some(d => ['R69', 'Z03.89'].includes(d.icd10Code))) {
      return res.status(400).json({ error: { message: 'Use Diagnosis deferred for this assessment-first plan. Screening and observation codes belong to the appropriate encounter.' } });
    }
    if (assessmentFirst && !planDxList.length) {
      primaryDiagnosisId = null;
      diagnosticJustification = String(req.body.diagnosisDeferralReason || '').trim().slice(0, 4000) || null;
    } else if (!planDxList.length) {
      if (!primaryDiagnosisId) {
        const primary = await getPrimaryClinicalDiagnosis({ agencyId, clientId });
        primaryDiagnosisId = primary?.id || null;
        diagnosticJustification ||= primary?.justification || null;
      }
      if (!primaryDiagnosisId && req.body.icd10Code && !sessionAttached) {
        planDxList.push(...normalizeTreatmentPlanDiagnoses([{
          icd10Code: req.body.icd10Code,
          description: req.body.diagnosisDescription,
          justification: diagnosticJustification
        }]));
      }
      if (sessionAttached && !primaryDiagnosisId) {
        return res.status(400).json({ error: {
          message: 'Primary diagnosis is required before saving a session-linked treatment plan. Finalize an intake note or add a diagnosis on the chart first.'
        } });
      }
    }

    if (finalizeRequested && req.body.signPlan === true) {
      providerStatement(planDxList, req.body.effectiveDate || req.body.effective_date, req.body.acknowledgedEventMonths);
    }
    let revisionSourceTool = null;
    if (requestedStatus === 'draft' && req.body.revisionOfPlanId != null) {
      const parent = await ClinicalTreatmentPlan.findById(parseIntValue(req.body.revisionOfPlanId));
      if (!parent || Number(parent.agency_id)!==agencyId || Number(parent.client_id)!==clientId
          || Number(parent.created_by_user_id)!==Number(req.user.id) || parent.status==='draft') {
        return res.status(403).json({error:{message:'Open your approved treatment plan before saving its working revision.'}});
      }
      revisionSourceTool = `note_aid_revision:${parent.id}`;
    }
    let planPathway = null;
    if (req.body.planAidId) {
      const [care, agency] = await Promise.all([readStaffCareEligibility(req.user.id, agencyId), Agency.findById(agencyId)]);
      planPathway = treatmentPlanPathway({ selected: req.body.planAidId, credentialTier: care.credentialTier, organizationSlug: agency?.slug });
    }
    let plan = await ClinicalTreatmentPlan.create({
      agencyId,
      clientId,
      clinicalSessionId: clinicalSessionId || null,
      clinicalNoteId: parseIntValue(req.body.clinicalNoteId),
      title: String(req.body.title || 'Treatment Plan').trim(),
      status: requestedStatus === 'draft' ? 'draft' : 'active',
      effectiveDate: req.body.effectiveDate || req.body.effective_date || null,
      dischargePlan: req.body.dischargePlan ? String(req.body.dischargePlan) : null,
      presentingProblem: req.body.presentingProblem || null,
      prescribedFrequency: req.body.prescribedFrequency || null,
      sourceToolId: revisionSourceTool || (assessmentFirst ? assessmentFirstSource
        : (req.body.sourceToolId && req.body.sourceToolId !== assessmentFirstSource ? String(req.body.sourceToolId) : null)),
      planAidId: planPathway?.id || null,
      createdByUserId: req.user.id,
      primaryDiagnosisId,
      diagnosticJustification,
      diagnoses: planDxList,
      stageDiagnoses: true,
      supersedesImportedDraftId: finalizeRequested ? sourceDraftPlanId : null,
      supersedesChartDraftId: chartDraftPlanId,
      goals: goals.map((g, i) => ({
        goalIndex: g.goalIndex || i + 1,
        goalText: String(g.goalText || g.text || ''),
        projectedCompletion: g.projectedCompletion || null,
        objectives: (g.objectives || []).map((o, j) => ({
          objectiveIndex: o.objectiveIndex || j + 1,
          objectiveText: String(o.objectiveText || o.text || ''),
          scaleCurrent: o.scaleCurrent ?? null,
          scaleTarget: o.scaleTarget ?? null,
          scaleDirection:
            o.scaleDirection === 'increase' || o.scaleDirection === 'decrease'
              ? o.scaleDirection
              : null,
          measurementMethod: o.measurementMethod || null,
          projectedCompletion: o.projectedCompletion || null,
          kioskPrompt: o.kioskPrompt || null, kioskPromptOther: o.kioskPromptOther || null,
          interventions: Array.isArray(o.interventions) ? o.interventions : []
        }))
      }))
    });

    try {
      const { fillEmptyKioskPrompts } = await import('../services/kioskObjectivePrompt.service.js');
      const prompts = chartDraftPlanId || req.body.planAuthoring === true ? [] : await fillEmptyKioskPrompts({ objectives: plan.goals.flatMap((g) => g.objectives || []).filter(o=>!String(o.measurement_method || '').startsWith('Alternate measure:')) });
      for (const row of prompts) await ClinicalTreatmentPlan.updateObjectiveKioskPrompts(row.id, { kioskPrompt: row.kiosk_prompt, kioskPromptOther: row.kiosk_prompt_other });
      plan = await ClinicalTreatmentPlan.findById(plan.id);
    } catch { /* A saved plan stays saved; questions can be retried from its chart panel. */ }

    // Client setup: importing/finalizing a plan replaces intake-packet bootstrap drafts.
    const sourceTool = String(req.body.sourceToolId || '').trim();
    if (sourceTool === 'note_aid_plan_import' || requestedStatus !== 'draft') {
      try {
        await ClinicalTreatmentPlan.voidPacketBootstrapDrafts({
          agencyId,
          clientId,
          exceptPlanId: plan?.id || null
        });
      } catch (voidErr) {
        console.warn('[treatment-plans] void bootstrap drafts failed', voidErr?.message || voidErr);
      }
    }

    if (!planDxList.length && plan?.id && primaryDiagnosisId) {
      await attachDiagnosisToTreatmentPlan({
        planId: plan.id,
        primaryDiagnosisId,
        diagnosticJustification
      });
    }

    let refreshed = plan?.id ? await ClinicalTreatmentPlan.findById(plan.id) : plan;
    primaryDiagnosisId = refreshed?.primary_diagnosis_id || primaryDiagnosisId;
    try {
      const { logNoteAidChartEvent } = await import('../services/noteAidChartAudit.service.js');
      await logNoteAidChartEvent(req, {
        clientId,
        agencyId,
        action: planDxList.length ? 'treatment_plan_diagnoses_updated' : 'treatment_plan_saved',
        metadata: { planId: refreshed?.id || plan?.id, primaryDiagnosisId }
      });
    } catch {
      // best-effort
    }
    let providerApproval = null;
    let providerApprovalError = null;
    if (finalizeRequested && req.body.signPlan === true && refreshed) {
      try {
        const { finalizeTreatmentPlanProviderSignature, treatmentPlanContentHash } =
          await import('../services/treatmentPlanApproval.service.js');
        const contentHash = await treatmentPlanContentHash(refreshed);
        const signed = await finalizeTreatmentPlanProviderSignature({ user: req.user, plan: refreshed, contentHash, reviewedAndAccurate: true, acknowledgedEventMonths: req.body.acknowledgedEventMonths });
        refreshed = signed.plan;
        providerApproval = signed.approval;
        await logNoteAidChartEvent(req, { agencyId, clientId, action: 'clinical_treatment_plan_provider_signed',
          metadata: { planId: refreshed.id, contentHash, assessmentFirst, diagnosisDeferred: assessmentFirst && !planDxList.length,
            planAuthorship: req.body.manualOnly === true ? 'manual' : req.body.aiContentUsed === true ? 'narriva_assisted' : null,
            dischargeReviewDeferred: req.body.dischargeReviewDeferred === true } });
        try {
          const { completeIntakePlanWork } = await import('../services/intakeTreatmentPlanWork.service.js');
          await completeIntakePlanWork(refreshed, { sourceNoteId: sourceIntakeNoteId });
        } catch { console.warn('[treatment-plan] Provider signature recorded. My Work could not be updated.'); }
        await recordSignedTreatmentPlanReviewSafely(refreshed, contentHash, req.body);
      } catch (error) {
        providerApprovalError = error.status && error.status < 500
          ? error.message : 'The plan was saved. Open its signature panel to confirm or retry your signature.';
        console.warn('[treatment-plan] Provider signature needs confirmation', error.code || error.status || 'unavailable');
      }
    }
    // An unsigned plan cannot be shared. Avoid invoking guardian delivery on the preparation path.
    const guardianSharing = refreshed?.status === 'active' && !providerApproval?.ready
      ? await shareSavedPlanToGuardians(refreshed, req.user.id) : null;
    return res.status(201).json({ plan: refreshed, primaryDiagnosisId: primaryDiagnosisId || null,
      guardianSharing, providerApproval, providerApprovalError });
  } catch (e) {
    if (['ER_BAD_FIELD_ERROR', 'ER_NO_SUCH_TABLE'].includes(e.code)) {
      console.warn('[treatment-plan] Storage schema could not accept the plan', e.code);
      return res.status(503).json({ error: {
        code: 'TREATMENT_PLAN_STORAGE_UNAVAILABLE',
        message: 'Treatment plan storage could not save this version. Keep the editor open and contact support.'
      } });
    }
    next(e);
  }
}

/** Discard a chart treatment-plan draft (not a Documentation Hub clinical_note_drafts row). */
export const discardTreatmentPlanDraft = async (req, res, next) => {
  try {
    const agencyId = parseIntValue(req.body.agencyId);
    const clientId = parseIntValue(req.body.clientId);
    const planId = parseIntValue(req.params.planId);
    if (!agencyId || !clientId || !planId) {
      return res.status(400).json({ error: { message: 'agencyId, clientId, and planId are required' } });
    }
    await ClinicalEligibilityService.ensureAgencyAccess({ reqUser: req.user, agencyId });
    const { withHistoricalImportLock } = await import('../services/ehrHistoricalImportLock.service.js');
    const { getTreatmentPlanApproval } = await import('../services/treatmentPlanApproval.service.js');
    const plan = await withHistoricalImportLock(agencyId, clientId, 'plan', async () => {
      const current = await ClinicalTreatmentPlan.findById(planId);
      if (Number(current?.agency_id) !== agencyId || Number(current?.client_id) !== clientId) return null;
      if (current.status === 'draft' && (await getTreatmentPlanApproval(current)).providerApproved) {
        throw Object.assign(new Error('This version has been signed. Open the treatment plan to create a revision.'), { status: 409 });
      }
      return ClinicalTreatmentPlan.discardDraft({ planId, agencyId, clientId });
    });
    if (!plan) return res.status(404).json({ error: { message: 'Treatment plan not found' } });
    return res.json({ plan });
  } catch (e) {
    if (e?.status) return res.status(e.status).json({ error: { message: e.message } });
    next(e);
  }
};

export const getClaimBillingMode = async (req, res, next) => {
  try {
    const agencyId = parseIntValue(req.query.agencyId);
    if (!agencyId) return res.status(400).json({ error: { message: 'agencyId is required' } });
    await ClinicalEligibilityService.ensureAgencyAccess({ reqUser: req.user, agencyId });
    const { getProviderClaimBillingMode } = await import('../services/resolveClaimProviders.service.js');
    const data = await getProviderClaimBillingMode({
      agencyId,
      providerUserId: Number(req.query.userId || req.user.id),
      requireStoredSetting: true
    });
    return res.json({
      mode: data.mode,
      billingSupervisorUserId: data.billingSupervisorUserId,
      preferredSupervisorUserId: data.preferredSupervisorUserId,
      supervisors: data.supervisors || []
    });
  } catch (e) {
    next(e);
  }
};

export const updateClaimBillingMode = async (req, res, next) => {
  try {
    const agencyId = parseIntValue(req.body.agencyId);
    if (!agencyId) return res.status(400).json({ error: { message: 'agencyId is required' } });
    await ClinicalEligibilityService.ensureAgencyAccess({ reqUser: req.user, agencyId });
    const { setProviderClaimBillingMode } = await import('../services/resolveClaimProviders.service.js');
    const data = await setProviderClaimBillingMode({
      agencyId,
      providerUserId: Number(req.body.userId || req.user.id),
      mode: req.body.mode,
      billingSupervisorUserId: req.body.billingSupervisorUserId !== undefined
        ? req.body.billingSupervisorUserId
        : req.body.preferredSupervisorUserId
    });
    return res.json({
      mode: data.mode,
      billingSupervisorUserId: data.billingSupervisorUserId,
      preferredSupervisorUserId: data.preferredSupervisorUserId,
      supervisors: data.supervisors || []
    });
  } catch (e) {
    if (e?.status) return res.status(e.status).json({ error: { message: e.message } });
    next(e);
  }
};

/** Client-setup only: eradicate intake-packet bootstrap treatment plan drafts. */
export const voidPacketBootstrapTreatmentPlanDrafts = async (req, res, next) => {
  try {
    const agencyId = parseIntValue(req.body.agencyId);
    const clientId = parseIntValue(req.body.clientId);
    if (!agencyId || !clientId) {
      return res.status(400).json({ error: { message: 'agencyId and clientId are required' } });
    }
    await ClinicalEligibilityService.ensureAgencyAccess({ reqUser: req.user, agencyId });
    const voided = await ClinicalTreatmentPlan.voidPacketBootstrapDrafts({
      agencyId,
      clientId,
      exceptPlanId: parseIntValue(req.body.exceptPlanId)
    });
    return res.json({ voided });
  } catch (e) {
    next(e);
  }
};

/** Parse pasted treatment plan text into a review model (no persistence). */
export const parseTreatmentPlanImport = async (req, res, next) => {
  try {
    const agencyId = parseIntValue(req.body.agencyId);
    // Parsing only structures submitted text; standalone library plans have no client yet.
    if (!agencyId) {
      return res.status(400).json({ error: { message: 'agencyId is required' } });
    }
    await ClinicalEligibilityService.ensureAgencyAccess({ reqUser: req.user, agencyId });
    const { parseTreatmentPlanText } = await import('../services/treatmentPlanImport.service.js');
    const parsed = parseTreatmentPlanText(req.body.text || req.body.planText || '');
    return res.json({ parsed });
  } catch (e) {
    next(e);
  }
};

/** Suggest a 1–10 scale rewrite for an imported objective (auto-applied in UI; clinician can still edit). */
export const normalizeTreatmentPlanObjective = async (req, res, next) => {
  try {
    const agencyId = parseIntValue(req.body.agencyId);
    const clientId = parseIntValue(req.body.clientId);
    if (!agencyId || !clientId) {
      return res.status(400).json({ error: { message: 'agencyId and clientId are required' } });
    }
    await ClinicalEligibilityService.ensureAgencyAccess({ reqUser: req.user, agencyId });
    const objectiveText = String(req.body.objectiveText || '').trim();
    if (!objectiveText) {
      return res.status(400).json({ error: { message: 'objectiveText is required' } });
    }
    const clinicianInstructions = String(req.body.clinicianInstructions || req.body.instructions || '').trim();
    const { suggestObjectiveScaleRewrite } = await import(
      '../services/treatmentPlanObjectiveNormalize.service.js'
    );
    const suggestion = await suggestObjectiveScaleRewrite(objectiveText, { clinicianInstructions, anchorsOnly: req.body.anchorsOnly === true });
    if (!suggestion) {
      return res.status(502).json({ error: { message: 'Could not generate a 1–10 scale suggestion' } });
    }
    return res.json({ suggestion });
  } catch (e) {
    next(e);
  }
};

/** Suggest discharge criteria / planning when missing from an imported plan. */
export const suggestTreatmentPlanDischarge = async (req, res, next) => {
  try {
    const agencyId = parseIntValue(req.body.agencyId);
    const clientId = parseIntValue(req.body.clientId);
    if (!agencyId || !clientId) {
      return res.status(400).json({ error: { message: 'agencyId and clientId are required' } });
    }
    await ClinicalEligibilityService.ensureAgencyAccess({ reqUser: req.user, agencyId });
    const { suggestDischargeCriteria } = await import(
      '../services/treatmentPlanObjectiveNormalize.service.js'
    );
    const suggestion = await suggestDischargeCriteria({
      presentingProblem: req.body.presentingProblem,
      diagnoses: req.body.diagnoses,
      goals: req.body.goals,
      prescribedFrequency: req.body.prescribedFrequency
    });
    if (!suggestion?.dischargePlan) {
      return res.status(502).json({ error: { message: 'Could not generate discharge criteria' } });
    }
    return res.json({ suggestion });
  } catch (e) {
    next(e);
  }
};

/** Session-aware treatment plan update proposal (provider must review/confirm). */
export const proposeTreatmentPlanUpdate = async (req, res, next) => {
  try {
    const agencyId = parseIntValue(req.body.agencyId);
    const clientId = parseIntValue(req.body.clientId);
    if (!agencyId || !clientId) {
      return res.status(400).json({ error: { message: 'agencyId and clientId are required' } });
    }
    await ClinicalEligibilityService.ensureAgencyAccess({ reqUser: req.user, agencyId });
    const { proposeTreatmentPlanUpdate: propose } = await import(
      '../services/treatmentPlanUpdater.service.js'
    );
    const planId = Number(req.body.currentPlan?.id || req.body.planId || 0);
    const plan = planId ? await ClinicalTreatmentPlan.findById(planId) : null;
    if (!plan || Number(plan.agency_id) !== agencyId || Number(plan.client_id) !== clientId) return res.status(404).json({ error: { message: 'Treatment plan not found for this client and agency.' } });
    const edits = req.body.currentPlan || {};
    const knownObjectives = new Map((plan.goals || []).flatMap((g) => (g.objectives || []).map((o) => [Number(o.id), o])));
    const currentPlan = { ...plan, ...edits, id: plan.id, client_id: plan.client_id, agency_id: plan.agency_id,
      goals: Array.isArray(edits.goals) ? edits.goals.map((g) => ({ ...g, objectives: (g.objectives || []).map((o) => ({ ...knownObjectives.get(Number(o.id)), ...o, id: knownObjectives.has(Number(o.id)) ? Number(o.id) : null, content_fingerprint: knownObjectives.get(Number(o.id))?.content_fingerprint, scale_start: knownObjectives.get(Number(o.id))?.scale_start })) })) : plan.goals };
    const [intakeContext,writingGuidance]=await Promise.all([
      loadTreatmentPlanIntakeContext({agencyId,clientId}),
      treatmentPlanWritingGuidance({agencyId,userId:req.user.id,planAidId:currentPlan.planAidId})
    ]);
    const result = await propose({
      agencyId,
      clientId,
      currentPlan,
      intakeEvidence:intakeContext?.evidence || '',
      writingGuidance,
      providerNarrative: req.body.providerNarrative || req.body.narrative || '',
      pasteRewriteSource: req.body.pasteRewriteSource || req.body.pasteText || '',
      progressExcerpt: req.body.progressExcerpt || '',
      renewalReason: req.body.renewalReason || '',
      sinceDate: req.body.sinceDate || null
    });
    return res.json(result);
  } catch (e) {
    next(e);
  }
};

export const listClientChart = async (req, res, next) => {
  try {
    const agencyId = parseIntValue(req.query.agencyId);
    const clientId = parseIntValue(req.params.clientId);
    if (!agencyId || !clientId) {
      return res.status(400).json({ error: { message: 'agencyId and clientId are required' } });
    }
    await ClinicalEligibilityService.ensureAgencyAccess({ reqUser: req.user, agencyId });

    const scope = req.auricwellPreview
      ? { clientIds: [clientId], agencyIds: [agencyId] }
      : await collectChartScope({ clientId, agencyId });
    const chartAgencyIds = scope.agencyIds.length ? scope.agencyIds : [agencyId];
    const chartClientIds = scope.clientIds.length ? scope.clientIds : [clientId];
    const agencyIn = chartAgencyIds.map(() => '?').join(',');
    const clientIn = chartClientIds.map(() => '?').join(',');

    let notes = [];
    try {
      const [noteRows] = await clinicalPool.execute(
        `SELECT n.id, n.client_id, JSON_UNQUOTE(JSON_EXTRACT(n.metadata_json, '$.structuredChart.packetIntakeDraftId')) AS preparation_id,
                n.clinical_session_id, n.title, n.note_type, n.version_number, n.provider_signed_at, n.supervisor_cosigned_at,
                n.is_billable, n.created_at, n.updated_at, n.created_by_user_id, n.agency_id,
                n.content_review_status, n.content_review_source,
                cs.service_code AS session_service_code
         FROM clinical_notes n
         LEFT JOIN clinical_sessions cs ON cs.id = n.clinical_session_id
         WHERE n.client_id IN (${clientIn}) AND n.is_deleted = 0 AND n.agency_id IN (${agencyIn})
         ORDER BY n.created_at DESC
         LIMIT 200`,
        [...chartClientIds, ...chartAgencyIds]
      );
      notes = noteRows || [];
    } catch (e) {
      if (!String(e?.message || '').includes('Unknown column') && e.code !== 'ER_BAD_FIELD_ERROR') throw e;
      const [noteRows] = await clinicalPool.execute(
        `SELECT n.id, n.client_id, JSON_UNQUOTE(JSON_EXTRACT(n.metadata_json, '$.structuredChart.packetIntakeDraftId')) AS preparation_id,
                n.clinical_session_id, n.title, n.note_type, n.version_number, n.provider_signed_at, n.supervisor_cosigned_at,
                n.is_billable, n.created_at, n.updated_at, n.created_by_user_id, n.agency_id,
                cs.service_code AS session_service_code
         FROM clinical_notes n
         LEFT JOIN clinical_sessions cs ON cs.id = n.clinical_session_id
         WHERE n.client_id IN (${clientIn}) AND n.is_deleted = 0 AND n.agency_id IN (${agencyIn})
         ORDER BY n.created_at DESC
         LIMIT 200`,
        [...chartClientIds, ...chartAgencyIds]
      );
      notes = noteRows || [];
    }
    const plans = await ClinicalTreatmentPlan.listByClient({ agencyId, clientId });
    const { annotateProviderSignedDrafts } = await import('../services/treatmentPlanApproval.service.js');
    await annotateProviderSignedDrafts(plans);
    const {
      pickAuthoritativeTreatmentPlan,
      resolvePrimaryDiagnosisForChart,
      presentingProblemFromPlan,
      isIntakeAutoTreatmentPlan
    } = await import('../services/treatmentPlanPrecedence.service.js');
    const {providerDocumentationPlans}=await import('../services/providerTreatmentPlan.service.js');
    const documentationContext=await chartDocumentationContext({actor:req.user,agencyId,clientId,appointmentId:req.query.appointmentId,clinicalSessionId:req.query.clinicalSessionId,dateOfService:req.query.dateOfService});
    const documentationPlans=await providerDocumentationPlans({agencyId,clientId,...documentationContext,plans});
    const authoritativeMeta = pickAuthoritativeTreatmentPlan(documentationPlans);
    // Prefer authoritative (imported) plan over a newer empty intake auto-draft.
    let latestPlanId = Number(authoritativeMeta?.id || 0);
    if (!latestPlanId && documentationPlans?.length) {
      const withGoals = documentationPlans.find((p) => !isIntakeAutoTreatmentPlan(p));
      latestPlanId = Number(withGoals?.id || 0);
    }
    const latestPlan = latestPlanId > 0 ? await ClinicalTreatmentPlan.findById(latestPlanId) : null;
    const latestPlanMeta = plans.find(plan => Number(plan.id) === latestPlanId);
    if (latestPlan && latestPlanMeta?.providerApproved) {
      latestPlan.providerApproved = true;
      latestPlan.providerSignedAt = latestPlanMeta.providerSignedAt;
      latestPlan.supervisorRequired = latestPlanMeta.supervisorRequired;
    }
    let diagnoses = [];
    try {
      const [dxRows] = await clinicalPool.execute(
        `SELECT id, icd10_code, description, concern_kind, justification, is_primary, is_active, onset_date, created_at, documentation_date
         FROM clinical_diagnoses
         WHERE agency_id = ? AND client_id = ?
         ORDER BY is_active DESC, is_primary DESC, created_at DESC
         LIMIT 100`,
        [agencyId, clientId]
      );
      diagnoses = dxRows || [];
    } catch (e) {
      if (e.code !== 'ER_BAD_FIELD_ERROR') throw e;
      try {
        const [dxRows] = await clinicalPool.execute(
          `SELECT id, icd10_code, description, justification, is_primary, is_active, onset_date, created_at
           FROM clinical_diagnoses
           WHERE agency_id = ? AND client_id = ?
           ORDER BY is_active DESC, is_primary DESC, created_at DESC
           LIMIT 100`,
          [agencyId, clientId]
        );
        diagnoses = dxRows || [];
      } catch (e2) {
        if (e2.code !== 'ER_BAD_FIELD_ERROR') throw e2;
        const [dxRows] = await clinicalPool.execute(
          `SELECT id, icd10_code, description, is_primary, is_active, onset_date, created_at
           FROM clinical_diagnoses
           WHERE agency_id = ? AND client_id = ?
           ORDER BY is_active DESC, is_primary DESC, created_at DESC
           LIMIT 100`,
          [agencyId, clientId]
        );
        diagnoses = dxRows || [];
      }
    }

    const intakeContext = await loadTreatmentPlanIntakeContext({agencyId,clientId});
    const currentContext = await readClientClinicalContext({agencyId,clientId});
    const diagnosticContext=await loadCurrentClinicalDiagnoses({agencyId,clientId},{chartDiagnoses:diagnoses,chartContext:currentContext,plans,intake:intakeContext});
    diagnoses=diagnosticContext.diagnoses;
    let encounterSet=null;
    const serviceDay=documentationContext.dateOfService;
    if (req.query.encounterDiagnosisSet==='1' && serviceDay && diagnosticContext.source?.documentedAt > serviceDay) {
      const stored=await encounterDiagnosisSet({agencyId,clientId},serviceDay);
      if (stored) encounterSet={id:stored.id,effectiveDate:stored.effectiveDate || stored.recordedAt.slice(0,10),diagnoses:stored.diagnoses.map(row=>({...row,icd10_code:row.icd10Code,is_primary:row.isPrimary?1:0}))};
    }
    const adjustmentIds = diagnoses.filter(row => row.id && /^F43\.2/i.test(row.icd10_code)).map(row => row.id);
    const [dateReviews] = adjustmentIds.length ? await clinicalPool.execute(
      `SELECT diagnosis_id,stressor_event_month FROM clinical_diagnosis_reviews WHERE agency_id=? AND client_id=?
        AND diagnosis_id IN (${adjustmentIds.map(() => '?').join(',')}) ORDER BY id DESC`, [agencyId,clientId,...adjustmentIds]
    ) : [[]];
    diagnoses = diagnoses.map(row => {
      if (!/^F43\.2/i.test(row.icd10_code)) return row;
      const review = dateReviews.find(item => Number(item.diagnosis_id) === Number(row.id));
      const intake = intakeContext?.diagnoses.find(item => item.icd10_code?.toUpperCase() === row.icd10_code?.toUpperCase());
      const month = row.stressor_event_month || row.stressorEventMonth || review?.stressor_event_month || row.review?.stressor_event_month || intake?.review?.stressor_event_month;
      return month ? { ...row, review: {stressor_event_month:month} } : row;
    });
    const presentingProblem = currentContext.presentingProblem ?? presentingProblemFromPlan(latestPlan) ?? intakeContext?.presentingProblem;
    const [sessions] = await clinicalPool.execute(
      `SELECT id, office_event_id, encounter_status, place_of_service, service_code, duration_minutes, is_telehealth,
              rendering_provider_user_id, scheduled_start_at, scheduled_end_at, created_at, agency_id
       FROM clinical_sessions
       WHERE client_id IN (${clientIn}) AND agency_id IN (${agencyIn})
       ORDER BY COALESCE(scheduled_start_at, created_at) DESC
       LIMIT 100`,
      [...chartClientIds, ...chartAgencyIds]
    );

    let billingEncounters = [];
    try {
      billingEncounters = await listBillingEncountersForClient({
        agencyId,
        agencyIds: chartAgencyIds,
        clientId,
        clientIds: chartClientIds,
        limit: 200
      });
    } catch {
      billingEncounters = [];
    }
    billingEncounters = await Promise.all(billingEncounters.map((encounter) =>
      schedulingResponseForUser(req.user, Number(encounter.agency_id || encounter.agencyId || agencyId), encounter)));

    let objectiveRatings = [];
    try {
      objectiveRatings = await ClinicalTreatmentObjectiveRating.listByClient({
        agencyId,
        clientId,
        limit: 100
      });
    } catch {
      objectiveRatings = [];
    }

    let noteAidDrafts = [];
    try {
      noteAidDrafts = await ClinicalNoteDraft.listForClient({
        clientId,
        clientIds: chartClientIds,
        agencyId,
        agencyIds: chartAgencyIds,
        limit: 100
      });
      noteAidDrafts = (noteAidDrafts || []).map((d) => ({
        id: d.id,
        service_code: d.service_code,
        date_of_service: d.date_of_service,
        initials: d.initials,
        created_at: d.created_at,
        updated_at: d.updated_at,
        office_event_id: d.office_event_id || null,
        clinical_session_id: d.clinical_session_id || null,
        has_output: !!(d.output_json && String(d.output_json).length > 2),
        author_name: [d.author_first_name, d.author_last_name].filter(Boolean).join(' ').trim() || null
      }));
    } catch {
      noteAidDrafts = [];
    }

    let intakeNotes = [];
    try {
      const ClientIntakeNoteDraft = (await import('../models/ClientIntakeNoteDraft.model.js')).default;
      const rows = await ClientIntakeNoteDraft.listForClient({ clientId, agencyId });
      const completed = completedPacketPreparations(rows, notes);
      intakeNotes = rows.filter(row => row.status !== 'failed').map(row => ({
        ...intakeDraftChartSummary(row, sessions), completed_preparation: completed.has(row.id)
      }));
    } catch {
      intakeNotes = [];
    }

    const pendingCosign = await mapPendingSupervisorCosign(notes || []);
    const notesOut = (notes || []).map((n) => {
      const nt = String(n.note_type || n.title || '').toUpperCase();
      const reviewOnly = nt.includes('TERMINATION') || nt.includes('CONTACT') || ['MISSED_APPOINTMENT','NO_SHOW'].includes(nt);
      return {
        ...n,
        needs_supervisor_cosign: reviewOnly ? false : !!pendingCosign.get(Number(n.id)),
        content_review_status: n.content_review_status || null,
        content_review_source: n.content_review_source || null,
        review_only: reviewOnly
      };
    });

    let contactNotes = [];
    try {
      const ClientNotes = (await import('../models/ClientNotes.model.js')).default;
      const allClientNotes = await ClientNotes.findByClientId(clientId, {
        hasAgencyAccess: true,
        canViewInternalNotes: true
      });
      contactNotes = (allClientNotes || [])
        .filter((cn) => String(cn.category || '').toLowerCase() === 'contact' || (['general', 'clinical'].includes(String(cn.category || '').toLowerCase()) && cn.is_internal_only))
        .slice(0, 100)
        .map((cn) => ({
          id: cn.id,
          category: cn.category,
          message: cn.message,
          author_name: cn.author_name || null,
          record_date: cn.record_date || null,
          created_at: cn.created_at,
          updated_at: cn.updated_at,
          is_internal_only: cn.is_internal_only
        }));
    } catch {
      contactNotes = [];
    }

    await logNoteAidChartEvent(req, { clientId, agencyId, action: 'clinical_record_viewed' });
    return res.json(await schedulingResponseForUser(req.user, agencyId, {
      notes: notesOut,
      plans: (plans || []).filter((p) => !isIntakeAutoTreatmentPlan(p)),
      documentationPlans,
      latestPlan: latestPlan || null,
      planOnFile:chartPlanSummary(plans),
      documentationProviderUserId:documentationContext.providerUserId,
      documentationDate:documentationContext.dateOfService || null,
      diagnoses: diagnoses || [],
      diagnosisSource:diagnosticContext.source,encounterDiagnosisSet:encounterSet,diagnosisImportWarnings:diagnosticContext.excluded,
      diagnosisAlerts: await listClientDiagnosisAlerts({agencyId,clientId}),
      presentingProblem: presentingProblem ?? null,
      currentClinicalContext: { presentingProblem: currentContext.presentingProblem, medications: currentContext.medications, revision: currentContext.revision },
      intakeContext: intakeContext ? {presentingProblem:intakeContext.presentingProblem,diagnoses:intakeContext.diagnoses,diagnosticJustification:intakeContext.diagnosticJustification,sourceIntakeNoteId:intakeContext.sourceIntakeNoteId} : null,
      sessions: sessions || [],
      billingEncounters,
      objectiveRatings,
      noteAidDrafts,
      intakeNotes,
      treatmentPlanIntakeStatus: planIntakeStatus({signed: Boolean(intakeContext?.sourceIntakeNoteId), drafts: intakeNotes}),
      contactNotes,
      treatmentPlanMaxAgeDays: await loadTreatmentPlanMaxAgeDays(agencyId),
      treatmentPlanRenewalPolicy: await loadRenewalPolicy(agencyId)
    }));
  } catch (e) {
    next(e);
  }
};

export const createObjectiveRating = async (req, res, next) => {
  try {
    requireStaffPlanActor(req.user);
    const objectiveId = parseIntValue(req.params.objectiveId);
    const agencyId = parseIntValue(req.body.agencyId);
    const clientId = parseIntValue(req.body.clientId);
    if (!objectiveId || !agencyId || !clientId) {
      return res.status(400).json({ error: { message: 'objectiveId, agencyId, and clientId are required' } });
    }
    await ClinicalEligibilityService.ensureAgencyAccess({ reqUser: req.user, agencyId });

    const [objRows] = await clinicalPool.execute(
      `SELECT o.*, g.treatment_plan_id, g.id AS goal_id, p.agency_id, p.client_id
       FROM clinical_treatment_plan_objectives o
       INNER JOIN clinical_treatment_plan_goals g ON g.id = o.goal_id
       INNER JOIN clinical_treatment_plans p ON p.id = g.treatment_plan_id
       WHERE o.id = ?
       LIMIT 1`,
      [objectiveId]
    );
    const objective = objRows?.[0];
    if (!objective) {
      return res.status(404).json({ error: { message: 'Objective not found' } });
    }
    if (Number(objective.agency_id) !== agencyId || Number(objective.client_id) !== clientId) {
      return res.status(403).json({ error: { message: 'Objective does not belong to this client' } });
    }

    const { requireNarrivaClient } = await import('../services/narrivaAccess.service.js');
    await requireNarrivaClient(req.user, agencyId, clientId);
    const draftId = parseIntValue(req.body.draftId);
    if (draftId) {
      const draft = await ClinicalNoteDraft.findByIdForUser({draftId,userId:req.user.id});
      if (!draft || Number(draft.client_id) !== clientId || Number(draft.agency_id) !== agencyId) {
        return res.status(403).json({error:{message:'Open your own session draft to edit its ratings.'}});
      }
      const [signed] = await clinicalPool.execute(`SELECT id FROM clinical_notes WHERE agency_id=? AND client_id=?
        AND provider_signed_at IS NOT NULL AND is_deleted=0
        AND JSON_UNQUOTE(JSON_EXTRACT(metadata_json,'$.draftId'))=? LIMIT 1`,[agencyId,clientId,String(draftId)]);
      if (signed.length) return res.status(409).json({error:{message:'Use the signed note correction workflow to change a signed observation.'}});
    }
    if (req.body.clinicalNoteId) {
      return res.status(409).json({error:{message:'Use the signed note correction workflow to change a signed observation.'}});
    }
    const disposition = String(req.body.disposition || 'rated').trim().toLowerCase();
    const allowed = new Set(['rated', 'measured', 'deferred', 'on_hold', 'not_addressed']);
    if (!allowed.has(disposition)) {
      return res.status(400).json({ error: { message: 'Invalid disposition' } });
    }

    const observation = String(req.body.notes || '').trim();
    if (observation.length > 1000) return res.status(400).json({ error: { message: 'Observation must be no longer than 1000 characters.' } });
    if (disposition === 'measured') {
      if (!/^alternate measure:/i.test(objective.measurement_method || '')) return res.status(400).json({ error: { message: 'Use the defined 1–10 scale for this objective.' } });
      if (!observation || observation.length > 1000) return res.status(400).json({ error: { message: 'Enter an observation of 1–1000 characters using the objective’s measure.' } });
    }
    let scaleValue = null;
    if (disposition === 'rated') {
      scaleValue = Number(req.body.scaleValue);
      if (!Number.isInteger(scaleValue) || scaleValue < 1 || scaleValue > 10) {
        return res.status(400).json({ error: { message: 'scaleValue must be an integer 1–10' } });
      }
    }

    const target =
      objective.scale_target != null ? Number(objective.scale_target) : null;
    const raterKind = req.body.raterKind || req.body.rater_kind || 'clinician';
    const dateOfService = req.body.dateOfService ? String(req.body.dateOfService).slice(0, 10) : null;
    const previous = await ClinicalTreatmentObjectiveRating.findPreviousSession({
      objectiveId, raterKind, dateOfService, raterLabel: req.body.raterLabel || req.body.rater_label || null
    });
    const progressLabel = disposition === 'rated'
      ? computeProgressLabel({ previousValue: previous?.scale_value ?? null, newValue: scaleValue, target }) : null;

    const existing = await ClinicalTreatmentObjectiveRating.findLatestForDedupe({
      objectiveId, raterKind, dateOfService, draftId,
      ratedByUserId: req.user.id, raterLabel: req.body.raterLabel || req.body.rater_label || null
    });
    if (existing) {
      const sameDisposition = String(existing.disposition || '') === disposition;
      const sameScale =
        disposition !== 'rated'
          || Number(existing.scale_value) === Number(scaleValue);
      const sameObservation = disposition !== 'measured' || maybeDecryptNotePayload(existing.notes) === observation;
      if (sameDisposition && sameScale && sameObservation) {
        return res.status(200).json({
          rating: existing,
          progressLabel: existing.progress_label || progressLabel,
          suggestUpdateTreatmentPlan: false,
          deduped: true
        });
      }
    }

    const rating = await ClinicalTreatmentObjectiveRating.create({
      agencyId,
      clientId,
      objectiveId,
      goalId: objective.goal_id,
      treatmentPlanId: objective.treatment_plan_id,
      ratedByUserId: req.user.id,
      scaleValue,
      scaleTargetAtRating: target,
      disposition,
      progressLabel,
      clinicalNoteId: parseIntValue(req.body.clinicalNoteId),
      draftId: parseIntValue(req.body.draftId),
      dateOfService,
      notes: req.body.notes ? maybeEncryptNotePayload(String(req.body.notes).trim()) : null,
      raterKind,
      raterLabel: req.body.raterLabel || req.body.rater_label || null
    });

    return res.status(201).json({
      rating,
      progressLabel,
      suggestUpdateTreatmentPlan: raterKind === 'clinician' && objectiveTargetReached({value:scaleValue,target,direction:objective.scale_direction,baseline:objective.scale_start})
    });
  } catch (e) {
    next(e);
  }
};

export const listClientObjectiveRatings = async (req, res, next) => {
  try {
    requireStaffPlanActor(req.user);
    const agencyId = parseIntValue(req.query.agencyId);
    const clientId = parseIntValue(req.params.clientId);
    if (!agencyId || !clientId) {
      return res.status(400).json({ error: { message: 'agencyId and clientId are required' } });
    }
    await ClinicalEligibilityService.ensureAgencyAccess({ reqUser: req.user, agencyId });
    const ratings = await ClinicalTreatmentObjectiveRating.listByClient({
      agencyId,
      clientId,
      limit: parseIntValue(req.query.limit) || 200
    });
    const guardianIds = [...new Set(ratings.filter(r => r.rater_kind === 'other' && /^guardian:\d+$/.test(String(r.rater_label || '')))
      .map(r => Number(r.rated_by_user_id)).filter(Boolean))];
    let guardianNames = new Map();
    if (guardianIds.length) {
      const [observers] = await pool.execute(`SELECT id,first_name,last_name FROM users WHERE id IN (${guardianIds.map(() => '?').join(',')})`, guardianIds);
      guardianNames = new Map(observers.map(u => [Number(u.id), [u.first_name, u.last_name].filter(Boolean).join(' ')]));
    }
    const reveal = String(req.query.reveal || '') === '1';
    const sanitized = (ratings || []).map((r) => {
      const row = { ...r };
      if (guardianNames.has(Number(row.rated_by_user_id))) row.observer_name = guardianNames.get(Number(row.rated_by_user_id));
      if (row.notes) {
        row.notes = maybeDecryptNotePayload(row.notes);
        if (!reveal) {
          row.notes_present = !!String(row.notes || '').trim();
          row.notes = null;
        }
      }
      return row;
    });
    return res.json({ ratings: sanitized });
  } catch (e) {
    next(e);
  }
};

export const setTreatmentPlanKioskShare = async (req, res, next) => {
  try {
    const planId = parseIntValue(req.params.planId);
    const agencyId = parseIntValue(req.body.agencyId);
    const clientId = parseIntValue(req.body.clientId);
    const enabled = req.body.enabled === true || req.body.enabled === 1 || req.body.enabled === '1';
    if (!planId || !agencyId || !clientId) {
      return res.status(400).json({ error: { message: 'planId, agencyId, and clientId are required' } });
    }
    await ClinicalEligibilityService.ensureAgencyAccess({ reqUser: req.user, agencyId });
    const plan = await ClinicalTreatmentPlan.findById(planId);
    if (!plan || Number(plan.agency_id) !== agencyId || Number(plan.client_id) !== clientId) {
      return res.status(404).json({ error: { message: 'Treatment plan not found' } });
    }
    await ClinicalTreatmentPlan.setKioskShare(planId, enabled);

    const objectives = [];
    for (const g of plan.goals || []) {
      for (const o of g.objectives || []) {
        if (o.superseded_at) continue;
        objectives.push(o);
      }
    }

    let prompts = objectives.map((o) => ({
      id: o.id,
      kiosk_prompt: o.kiosk_prompt || null,
      kiosk_prompt_other: o.kiosk_prompt_other || null
    }));

    if (enabled) {
      const Client = (await import('../models/Client.model.js')).default;
      const client = await Client.findById(clientId);
      const clientName = [client?.first_name, client?.last_name].filter(Boolean).join(' ').trim()
        || client?.full_name
        || 'the client';
      const { fillEmptyKioskPrompts } = await import('../services/kioskObjectivePrompt.service.js');
      prompts = await fillEmptyKioskPrompts({ clientName, objectives });
      for (const row of prompts) {
        const existing = objectives.find((o) => Number(o.id) === Number(row.id));
        const clientChanged = String(existing?.kiosk_prompt || '') !== String(row.kiosk_prompt || '');
        const otherChanged = String(existing?.kiosk_prompt_other || '') !== String(row.kiosk_prompt_other || '');
        if (clientChanged || otherChanged) {
          await ClinicalTreatmentPlan.updateObjectiveKioskPrompts(row.id, {
            kioskPrompt: row.kiosk_prompt,
            kioskPromptOther: row.kiosk_prompt_other
          });
        }
      }
    }

    const updated = await ClinicalTreatmentPlan.findById(planId);
    return res.json({ plan: updated, prompts });
  } catch (e) {
    next(e);
  }
};

export const updateTreatmentPlanPrescribedFrequency = async (req, res, next) => {
  try {
    const planId = parseIntValue(req.params.planId);
    const agencyId = parseIntValue(req.body.agencyId);
    const clientId = parseIntValue(req.body.clientId);
    const prescribedFrequency = req.body.prescribedFrequency != null
      ? String(req.body.prescribedFrequency).trim()
      : '';
    if (!planId || !agencyId || !clientId) {
      return res.status(400).json({ error: { message: 'planId, agencyId, and clientId are required' } });
    }
    await ClinicalEligibilityService.ensureAgencyAccess({ reqUser: req.user, agencyId });
    const plan = await ClinicalTreatmentPlan.updatePrescribedFrequency({
      planId,
      agencyId,
      clientId,
      prescribedFrequency
    });
    const guardianSharing = await shareSavedPlanToGuardians(plan, req.user.id);
    return res.json({ plan, guardianSharing });
  } catch (e) {
    if (e?.status === 404) {
      return res.status(404).json({ error: { message: e.message || 'Treatment plan not found' } });
    }
    next(e);
  }
};

export const updateObjectiveKioskPrompts = async (req, res, next) => {
  try {
    const objectiveId = parseIntValue(req.params.objectiveId);
    const agencyId = parseIntValue(req.body.agencyId);
    const clientId = parseIntValue(req.body.clientId);
    if (!objectiveId || !agencyId || !clientId) {
      return res.status(400).json({ error: { message: 'objectiveId, agencyId, and clientId are required' } });
    }
    await ClinicalEligibilityService.ensureAgencyAccess({ reqUser: req.user, agencyId });
    const [objRows] = await clinicalPool.execute(
      `SELECT o.*, p.agency_id, p.client_id, p.id AS treatment_plan_id, p.status AS plan_status, p.created_by_user_id AS plan_author_user_id
       FROM clinical_treatment_plan_objectives o
       INNER JOIN clinical_treatment_plan_goals g ON g.id = o.goal_id
       INNER JOIN clinical_treatment_plans p ON p.id = g.treatment_plan_id
       WHERE o.id = ?
       LIMIT 1`,
      [objectiveId]
    );
    const objective = objRows?.[0];
    if (!objective || Number(objective.agency_id) !== agencyId || Number(objective.client_id) !== clientId) {
      return res.status(404).json({ error: { message: 'Objective not found' } });
    }
    if (req.body.generate === true) {
      const { fillEmptyKioskPrompts } = await import('../services/kioskObjectivePrompt.service.js');
      const [row] = await fillEmptyKioskPrompts({ objectives: [{ ...objective, kiosk_prompt: null, kiosk_prompt_other: null }] });
      await ClinicalTreatmentPlan.updateObjectiveKioskPrompts(objectiveId, { kioskPrompt: row.kiosk_prompt, kioskPromptOther: row.kiosk_prompt_other });
      return res.json({ objective: { ...objective, ...row, kiosk_prompt_verified_at: null, kiosk_prompt_verified_by: null, kiosk_prompt_other_verified_at: null, kiosk_prompt_other_verified_by: null } });
    }
    if (req.body.verifyField) {
      const field = req.body.verifyField;
      if (!['kiosk_prompt', 'kiosk_prompt_other'].includes(field) || !String(req.body.expectedQuestion || '').trim() || req.body.expectedQuestion !== objective[field]) return res.status(409).json({ error: { message: 'The question changed. Reload and review it before verifying.' } });
      const [result] = await clinicalPool.execute(`UPDATE clinical_treatment_plan_objectives SET ${field}_verified_at = NOW(), ${field}_verified_by = ? WHERE id = ? AND ${field} = ?`, [req.user.id, objectiveId, req.body.expectedQuestion]);
      if (!result.affectedRows) return res.status(409).json({ error: { message: 'The question changed. Review it again.' } });
      return res.json({ ok: true, verifiedAt: new Date().toISOString(), verifiedBy: req.user.id });
    }
    if (req.body.interventions !== undefined) {
      if (!Array.isArray(req.body.interventions) || req.body.interventions.some((item) => typeof item !== 'string' || item.length > 160)) return res.status(400).json({ error: { message: 'Use an array of intervention names, each up to 160 characters.' } });
      if (String(objective.plan_status).toLowerCase() !== 'draft') return res.status(409).json({ error: { message: 'Create a treatment-plan revision before changing interventions on an approved plan.' } });
      if (Number(objective.plan_author_user_id) !== Number(req.user.id)) return res.status(403).json({ error: { message: 'The plan author must prepare clinical content changes for review.' } });
      const updated = await ClinicalTreatmentPlan.updateDraftObjectiveInterventions({ objectiveId, agencyId, clientId, actorUserId: req.user.id, interventions: req.body.interventions });
      if (!updated) return res.status(409).json({ error: { message: 'This plan changed during review. Open its current draft before editing interventions.' } });
    }
    await ClinicalTreatmentPlan.updateObjectiveKioskPrompts(objectiveId, {
      kioskPrompt: req.body.kioskPrompt !== undefined ? req.body.kioskPrompt : undefined,
      kioskPromptOther: req.body.kioskPromptOther !== undefined ? req.body.kioskPromptOther : undefined
    });
    const guardianSharing = req.body.interventions !== undefined
      ? await shareSavedPlanToGuardians(await ClinicalTreatmentPlan.findById(objective.treatment_plan_id), req.user.id)
      : null;
    return res.json({ ok: true, guardianSharing });
  } catch (e) {
    next(e);
  }
};

export const amendTreatmentPlan = async (req, res, next) => {
  try {
    const planId = parseIntValue(req.params.planId);
    const agencyId = parseIntValue(req.body.agencyId);
    const clientId = parseIntValue(req.body.clientId);
    if (!planId || !agencyId || !clientId) {
      return res.status(400).json({ error: { message: 'planId, agencyId, and clientId are required' } });
    }
    await ClinicalEligibilityService.ensureAgencyAccess({ reqUser: req.user, agencyId });
    const goals = Array.isArray(req.body.goals) ? req.body.goals : [];
    const plan = await reviseTreatmentPlanForReview({
      planId,
      agencyId,
      clientId,
      user: req.user,
      effectiveDate: req.body.effectiveDate || null,
      goals: goals.map((g, i) => ({
        goalId: parseIntValue(g.goalId),
        goalIndex: g.goalIndex || i + 1,
        goalText: g.goalText != null ? String(g.goalText) : undefined,
        projectedCompletion: g.projectedCompletion,
        objectives: (g.objectives || []).map((o, j) => ({
          objectiveId: parseIntValue(o.objectiveId),
          objectiveIndex: o.objectiveIndex || j + 1,
          objectiveText: o.objectiveText != null ? String(o.objectiveText) : undefined,
          scaleCurrent: o.scaleCurrent,
          scaleTarget: o.scaleTarget,
          measurementMethod: o.measurementMethod
        }))
      }))
    });

    // Keep amended plans linked to primary diagnosis when present on chart.
    try {
      let primaryDiagnosisId = parseIntValue(req.body.primaryDiagnosisId);
      let diagnosticJustification = req.body.diagnosticJustification
        ? String(req.body.diagnosticJustification).trim()
        : null;
      if (!primaryDiagnosisId) {
        const primary = await getPrimaryClinicalDiagnosis({ agencyId, clientId });
        if (primary) {
          primaryDiagnosisId = primary.id;
          if (!diagnosticJustification && primary.justification) {
            diagnosticJustification = String(primary.justification);
          }
        }
      }
      if (plan?.id && primaryDiagnosisId) {
        await attachDiagnosisToTreatmentPlan({
          planId: plan.id,
          primaryDiagnosisId,
          diagnosticJustification
        });
      }
    } catch (e) {
      console.warn('[amendTreatmentPlan] diagnosis attach skipped:', e?.message);
    }

    const refreshedPlan = await ClinicalTreatmentPlan.findById(plan.id);
    const guardianSharing = await shareSavedPlanToGuardians(refreshedPlan, req.user.id);
    return res.json({ plan: refreshedPlan, guardianSharing });
  } catch (e) {
    if (String(e.message || '').includes('requires at least one new objective')) {
      return res.status(400).json({ error: { message: e.message } });
    }
    next(e);
  }
};

export const updateEncounter = async (req, res, next) => {
  try {
    const sessionId = parseIntValue(req.params.sessionId);
    const session = await ClinicalSession.findById(sessionId);
    if (!session) return res.status(404).json({ error: { message: 'Clinical session not found' } });
    await ClinicalEligibilityService.ensureAgencyAccess({ reqUser: req.user, agencyId: session.agency_id });

    const fields = [];
    const vals = [];
    const map = {
      encounterStatus: 'encounter_status',
      placeOfService: 'place_of_service',
      durationMinutes: 'duration_minutes',
      isTelehealth: 'is_telehealth',
      renderingProviderUserId: 'rendering_provider_user_id'
    };
    for (const [bodyKey, col] of Object.entries(map)) {
      if (req.body?.[bodyKey] === undefined) continue;
      fields.push(`${col} = ?`);
      if (bodyKey === 'isTelehealth') vals.push(req.body[bodyKey] ? 1 : 0);
      else if (bodyKey === 'durationMinutes' || bodyKey === 'renderingProviderUserId') {
        vals.push(parseIntValue(req.body[bodyKey]));
      } else vals.push(String(req.body[bodyKey]));
    }
    if (!fields.length) return res.status(400).json({ error: { message: 'No encounter fields to update' } });
    if (Object.keys(map).some(key => key !== 'encounterStatus' && req.body?.[key] !== undefined)) {
      const [[signed]] = await clinicalPool.execute('SELECT id FROM clinical_notes WHERE clinical_session_id=? AND agency_id=? AND is_deleted=0 AND provider_signed_at IS NOT NULL LIMIT 1',[sessionId,session.agency_id]);
      if (signed) return res.status(409).json({error:{message:'Correct signed encounter details through an attributed service-detail amendment and supervisor approval.'}});
    }
    vals.push(sessionId);
    await clinicalPool.execute(
      `UPDATE clinical_sessions SET ${fields.join(', ')}, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
      vals
    );
    const updated = await ClinicalSession.findById(sessionId);
    return res.json({ session: updated });
  } catch (e) {
    next(e);
  }
};

export const getClinicalNoteById = async (req, res, next) => {
  try {
    const noteId = parseIntValue(req.params.noteId);
    if (!noteId) {
      return res.status(400).json({ error: { message: 'noteId is required' } });
    }

    let note = await ClinicalNote.findById(noteId);
    if (!note || note.is_deleted) {
      return res.status(404).json({ error: { message: 'Note not found' } });
    }
    const requestedAgencyId = Number(req.query?.agencyId || req.medicalBillingAgencyId || note.agency_id);
    if (requestedAgencyId !== Number(note.agency_id)) return res.status(404).json({ error: { message: 'Note not found in this agency.' } });
    await ClinicalEligibilityService.ensureAgencyAccess({ reqUser: req.user, agencyId: note.agency_id });

    let [[originalSession]] = note.clinical_session_id ? await clinicalPool.execute(
      'SELECT * FROM clinical_sessions WHERE id=? AND agency_id=? AND client_id=?',
      [note.clinical_session_id,note.agency_id,note.client_id]).catch(()=>{throw Object.assign(new Error('Unable to load the linked encounter details. Please try again.'),{status:503});}) : [[{}]];
    if (note.clinical_session_id && !originalSession) throw Object.assign(new Error('The linked encounter is unavailable.'),{status:409});
    if (!note.provider_signed_at) originalSession = await withBookedServiceLocation(originalSession, parseObject(note.metadata_json));
    let approvedContext;
    let historyHold = false;
    try {
      approvedContext = await getApprovedClinicalContext({ note, session: originalSession || {} });
    } catch (error) {
      if (!note.provider_signed_at || error.code !== 'SIGNED_NOTE_HISTORY_UNINITIALIZED') throw error;
      // Display the stored chart original explicitly. Claim and revision actions still require a verified head.
      historyHold = true;
      approvedContext = { note, session: originalSession || {}, version: null };
    }
    note = approvedContext.note;
    const versions = note.provider_signed_at && !historyHold ? await getRevisionSummary({noteId:note.id,agencyId:note.agency_id}) : null;
    const signingToken = note.provider_signed_at ? null : clinicalNoteSnapshotHash(note,originalSession || {});

    let plain = maybeDecryptNotePayload(note.note_payload);
    let outputJson = null;
    if (plain) {
      try {
        outputJson = typeof plain === 'string' ? JSON.parse(plain) : plain;
      } catch {
        outputJson = { sections: { Narrative: String(plain) }, meta: {} };
      }
    }

    let metadata = {};
    try {
      metadata =
        typeof note.metadata_json === 'string'
          ? JSON.parse(note.metadata_json || '{}')
          : note.metadata_json || {};
    } catch {
      metadata = {};
    }

    let officeEventId = metadata?.officeEventId || null;
    let clinicalSessionId = note.clinical_session_id || null;
    if (clinicalSessionId && !officeEventId) {
      try {
        const [sess] = await clinicalPool.execute(
          `SELECT office_event_id FROM clinical_sessions WHERE id = ? LIMIT 1`,
          [clinicalSessionId]
        );
        officeEventId = sess?.[0]?.office_event_id || null;
      } catch {
        // ignore
      }
    }

    const standalone = !clinicalSessionId && !officeEventId;
    const pendingCosign = await mapPendingSupervisorCosign([note]);
    const needsSupervisorCosign = versions?.effectiveRevision?.approval && !versions?.pendingRevisionId ? false : !!pendingCosign.get(Number(note.id));
    const structuredChart = metadata?.structuredChart || null;

    let primaryDiagnosis = null;
    const dxId = note.primary_diagnosis_id || metadata?.primaryDiagnosisId || null;
    if (dxId) {
      try {
        const [dxRows] = await clinicalPool.execute(
          `SELECT id, icd10_code, description, is_primary, justification
           FROM clinical_diagnoses
           WHERE id=? AND agency_id=? AND client_id=?
           LIMIT 1`,
          [Number(dxId),note.agency_id,note.client_id]
        );
        primaryDiagnosis = dxRows?.[0] || null;
      } catch {
        primaryDiagnosis = null;
      }
    }
    if (!primaryDiagnosis && note.client_id && !note.provider_signed_at) {
      try {
        primaryDiagnosis = await getPrimaryClinicalDiagnosis({
          agencyId: note.agency_id,
          clientId: note.client_id
        });
      } catch {
        primaryDiagnosis = null;
      }
    }

    let objectiveRatings = [];
    if (note.client_id) {
      try {
        objectiveRatings = await ClinicalTreatmentObjectiveRating.listForClinicalNote({
          agencyId: note.agency_id,
          clientId: note.client_id,
          clinicalNoteId: note.id,
          draftId: metadata?.draftId || null,
          dateOfService: metadata?.dateOfService || null
        });
      } catch {
        objectiveRatings = [];
      }
    }

    const diagnosticJustification =
      note.diagnostic_justification
      || structuredChart?.diagnosticJustification
      || primaryDiagnosis?.justification
      || null;

    async function loadNoteClinician(userId) {
      if (!userId) return null;
      const [[user]] = await pool.execute(
        'SELECT id, first_name, last_name, credential, email FROM users WHERE id = ? LIMIT 1', [Number(userId)]
      );
      if (!user) return null;
      return { id: user.id, name: [user.first_name, user.last_name].filter(Boolean).join(' ') || null,
        credentials: user.credential || null, email: user.email || null };
    }
    const signerId = note.provider_signed_by_user_id || note.created_by_user_id || metadata?.signedByUserId || metadata?.providerUserId || null;
    const serviceDetailSession = approvedContext.session || {};
    const treatingId = serviceDetailSession.provider_user_id || signerId;
    const treatingClinician = await loadNoteClinician(treatingId);
    const signer = Number(treatingId) === Number(signerId) ? treatingClinician : await loadNoteClinician(signerId);
    const billingAccess = await hasSchedulingBillingAccess(req.user, note.agency_id);
    const providerSigner = signer && billingAccess ? {
      ...signer, npi: await providerBillingNpi({ agencyId: note.agency_id, userId: signer.id }).catch(() => null)
    } : signer;

    let sessionTiming = null;
    if (clinicalSessionId || note.clinical_version_encounter_context) {
      try {
        const s = approvedContext.session;
        if (!s) throw new Error('Linked encounter unavailable');
        if (s) {
          sessionTiming = {
            appointmentId: s.appointment_id || null,
            sourceTimezone: s.source_timezone || 'UTC',
            serviceLocationId: s.service_location_id || null,
            placeOfService: s.place_of_service || null,
            timeZone: s.source_timezone || null,
            startAt: s.scheduled_start_at || null,
            endAt: s.scheduled_end_at || null,
            durationMinutes: s.duration_minutes ?? null,
            serviceCode: s.service_code || null,
            locationLabel: sessionLocationLabel(s),
            providerUserId: s.provider_user_id || null
          };
        }
      } catch {
        throw Object.assign(new Error('Unable to load the linked encounter details. Please try again.'), { status: 503 });
      }
    }

    let linkedClaim = null;
    let claimLookupUnavailable = false;
    let claimLookupAmbiguous = false;
    try {
      const {readNoteClaimRecord} = await import('../services/noteClaimConfiguration.service.js');
      const claimRow = billingAccess ? await readNoteClaimRecord(note) : null;
      claimLookupAmbiguous = claimRow?.ambiguous === true;
      if (claimRow && !claimLookupAmbiguous) {
        const raw = String(
          claimRow.claim_status || claimRow.claim_md_status || claimRow.billing_status || claimRow.status || ''
        ).toLowerCase();
        let statusKey = 'waiting';
        if (/submit|sent|transmit/.test(raw)) statusKey = 'submitted';
        else if (/reject|deny|denied/.test(raw)) statusKey = 'rejected';
        else if (/paid/.test(raw)) statusKey = 'complete';
        else if (/pend|wait|draft|ready|queue/.test(raw)) statusKey = 'waiting';
        linkedClaim = {
          id: claimRow.id,
          placeOfService: claimRow.place_of_service || null,
          reference: claimRow.claim_reference || claimRow.claim_number || `Claim #${claimRow.id}`,
          linkSource: Number(claimRow.link_rank)===3 ? 'encounter' : 'note',
          statusKey,
          statusLabel:
            statusKey === 'submitted' ? 'Submitted'
              : statusKey === 'rejected' ? 'Rejected'
                : statusKey === 'complete' ? 'Complete'
                  : 'Waiting',
          billingNpi: claimRow.billing_npi || null,
          renderingNpi: claimRow.rendering_npi || null
        };
      }
    } catch {
      claimLookupUnavailable = true;
    }

    let clientPayer = null;
    if (billingAccess && note.client_id) {
      const insurance = await readClientInsurance(note.client_id, note.agency_id);
      if (insurance) clientPayer = { name: insurance.primary?.insurerName || null, memberId: insurance.primary?.memberId || null };
    }

    await logNoteAidChartEvent(req, { clientId: note.client_id, agencyId: note.agency_id, action: 'clinical_note_viewed', metadata: { noteId: note.id, clinicalSessionId: note.clinical_session_id || null } });
    const serviceDetailView = effectiveServiceDetails(note,serviceDetailSession);
    const savedLocation = serviceDetailView.locationSnapshot || note.clinical_version_encounter_context?.locationSnapshot || structuredChart?.locationSnapshot || metadata.locationSnapshot;
    if (savedLocation) serviceDetailView.locationAddress = [savedLocation.streetAddress, savedLocation.city, savedLocation.state, savedLocation.postalCode].filter(Boolean).join(', ');
    let claimConfiguration = null;
    if (billingAccess && clinicalSessionId && (!linkedClaim?.billingNpi || !linkedClaim?.renderingNpi)) {
      const { readNoteClaimConfiguration } = await import('../services/noteClaimConfiguration.service.js');
      claimConfiguration = await readNoteClaimConfiguration({agencyId:note.agency_id, sessionId:clinicalSessionId,
        session:serviceDetailSession, dateOfService:metadata.dateOfService || note.clinical_version_encounter_context?.dateOfService});
    }
    const billingStage = versions ? clinicalBillingStageFromSummary(note, versions) : null;
    let serviceDetailProposal = null;
    if (metadata.source === H0002_SOURCE && metadata.screeningTaskId && !metadata.structuredChart?.participants) {
      try {
        const source = await loadScreeningSource(metadata.screeningTaskId);
        if (Number(source.client.id)===Number(note.client_id) && Number(source.task.assigned_to_agency_id)===Number(note.agency_id)) serviceDetailProposal=screeningEncounterProposal(source);
      } catch { /* Missing source evidence leaves manual confirmation available. */ }
    }
    let canSuperviseReview = false;
    try { canSuperviseReview = Number((await resolveNoteDocumentationPolicy(note)).supervisorUserId) === Number(req.user.id) && Number(note.provider_signed_by_user_id || note.created_by_user_id) !== Number(req.user.id); } catch { /* Authorization fails closed. */ }
    let submissionReview = null;
    if ((canSuperviseReview || Number(note.provider_signed_by_user_id || note.created_by_user_id) === Number(req.user.id)) && note.provider_signed_at) {
      const { recordedSubmissionReview, submissionReviewDisplay } = await import('../services/narrivaReview.service.js');
      try {
        submissionReview = submissionReviewDisplay(await recordedSubmissionReview({
          source: note, agencyId: note.agency_id, noteId: note.id
        })).submissionReview;
      } catch {
        submissionReview = submissionReviewDisplay(null).submissionReview;
      }
    }
    const originalRevision = versions?.revisions?.find(revision => Number(revision.id) === Number(versions.originalRevisionId));
    const coveringSignature = originalRevision?.signatures?.find(signature => signature.action === 'initial_covering_sign');
    const isOriginalAuthor = Number(note.created_by_user_id) === Number(req.user.id);
    const displayedReviewRequests = canSuperviseReview || isOriginalAuthor
      ? reviewRequestsForDisplay({reviewRequests: (Array.isArray(metadata.reviewRequests) ? metadata.reviewRequests : []).filter(row => !row.acknowledgedAt && !row.resolvedAt && !row.dismissedAt)})
      : [];
    const {reviewRequests: internalReviewRequests, ...chartMetadata} = metadata;
    const reviewerIds = [...new Set(displayedReviewRequests.filter(request => !request.createdByName)
      .map(request => Number(request.createdByUserId)).filter(id => Number.isSafeInteger(id) && id > 0))];
    if (reviewerIds.length) {
      const [reviewers] = await pool.execute(`SELECT id,first_name,last_name FROM users WHERE id IN (${reviewerIds.map(() => '?').join(',')})`, reviewerIds);
      for (const request of displayedReviewRequests) {
        const reviewer = reviewers.find(row => Number(row.id) === Number(request.createdByUserId));
        if (reviewer) request.createdByName = [reviewer.first_name, reviewer.last_name].filter(Boolean).join(' ');
      }
    }
    let coveringAuthority = null;
    if (!note.provider_signed_at && note.clinical_session_id && (Number(note.created_by_user_id)!==Number(req.user.id) || Number(originalSession?.provider_user_id)!==Number(req.user.id)) &&
        ['admin','super_admin','agency_admin'].includes(req.user.role)) {
      try {
        const {coveringNoteAuthority,coveringReviewToken}=await import('../services/coveringNoteAttestation.service.js');
        const authority=await coveringNoteAuthority(req.user,note,originalSession);
        let requiresPlanException = false;
        if (!isNonBillableDocument(note)) {
          try {
            const planState = await loadEncounterTreatmentPlanEligibility({
              agencyId: note.agency_id,
              clientId: note.client_id,
              providerUserId: authority.renderingUserId,
              dateOfService: metadata.dateOfService || null
            });
            requiresPlanException = !planState?.eligible && planState?.exceptionAllowed === true;
          } catch { /* Fail open on preflight hint; sign endpoint still enforces plan eligibility. */ }
        }
        coveringAuthority={...authority,reviewToken:coveringReviewToken(note,authority,signingToken),requiresPlanException};
      }
      catch (failure) { if (![403,404,409].includes(failure.status)) console.warn('[clinical-note] Could not verify covering authority'); }
    }
    const clinicalSigner = CLINICAL_SIGNER_ROLES.has(String(req.user.role || req.user.effectiveRole || '').toLowerCase());
    let clientName = metadata.clientName || null;
    if (note.client_id) {
      const [[client]] = await pool.execute('SELECT full_name,initials FROM clients WHERE id=?',[note.client_id]);
      clientName = client?.full_name || client?.initials || clientName;
    }

    return res.json(await schedulingResponseForUser(req.user, note.agency_id, {
      note: {
        id: note.id,
        agencyId: note.agency_id,
        clientId: note.client_id,
        clientName,
        historyHold,
        canSuperviseReview: canSuperviseReview && !historyHold,
        submissionReview,
        reviewProviderId: noteServiceProviderId(note),
        coveringAuthority,
        coveringAttestation: note.provider_signed_at && note.covering_rendered_by_user_id ? coveringSignature?.attestation?.covering || null : null,
        canSignClinicalNote: clinicalSigner && !note.provider_signed_at && !note.covering_rendered_by_user_id && Number(note.created_by_user_id)===Number(req.user.id),
        canSignAddendum: !historyHold && clinicalSigner && !!note.provider_signed_at && (canSuperviseReview || Number(note.provider_signed_by_user_id || note.created_by_user_id)===Number(req.user.id)),
        signingToken,
        clinicalVersion: approvedContext.version,
        contentHash: note.clinical_version_content_hash || note.content_hash || null,
        versions,
        reviewSnapshotToken: reviewSnapshotToken(note,serviceDetailSession),
        isBillable: !isNonBillableDocument(note),
        reviewRequests: displayedReviewRequests,
        serviceDetailAmendments: metadata.serviceDetailAmendments || [],
        serviceTimeZone: sessionTiming?.timeZone || 'America/Denver',
        effectiveServiceDetails: serviceDetailView,
        billingStage,
        serviceDetailProposal,
        pendingServiceDetails: pendingServiceDetails(metadata),
        title: note.title,
        noteType: note.note_type || metadata?.noteType || null,
        serviceCode: metadata?.serviceCode || sessionTiming?.serviceCode || null,
        billingPrimaryUnits: metadata?.billingPrimaryUnits || 1,
        billingAddons: metadata?.billingAddons || [],
        clinicalSessionId,
        officeEventId,
        standalone,
        providerSignedAt: note.provider_signed_at || null,
        signatures: await clinicalNoteSignatureView(note,versions,providerSigner),
        providerReview: note.content_review_source === 'provider_review' ? (typeof note.content_review_json === 'string' ? JSON.parse(note.content_review_json) : note.content_review_json) : null,
        providerSignedByUserId: note.provider_signed_by_user_id || null,
        supervisorCosignedAt: note.supervisor_cosigned_at || null,
        supervisorCosignedByUserId: note.supervisor_cosigned_by_user_id || null,
        needsSupervisorCosign,
        attestation: versions ? originalRevision?.snapshot?.metadataJson?.attestation || null : metadata?.attestation || null,
        supervisorCosign: metadata?.supervisorCosign || null,
        supervisorCosignHistory: metadata?.supervisorCosignHistory || [],
        dateOfService: metadata?.dateOfService || null,
        createdAt: note.created_at,
        updatedAt: note.updated_at,
        outputJson,
        metadata: chartMetadata,
        structuredChart,
        sessionTiming,
        treatingClinician,
        providerSigner,
        linkedClaim,
        canViewClaimData: billingAccess,
        ...(billingAccess ? {claimConfiguration, claimLookupUnavailable, claimLookupAmbiguous} : {}),
        clientPayer,
        locationLabel: serviceDetailView.locationLabel,
        startTime: serviceDetailView.startTime,
        endTime: serviceDetailView.endTime,
        durationMinutes: serviceDetailView.durationMinutes,
        primaryDiagnosis: primaryDiagnosis
          ? {
              id: primaryDiagnosis.id,
              icd10Code: primaryDiagnosis.icd10_code || null,
              description: primaryDiagnosis.description || null,
              isPrimary: !!primaryDiagnosis.is_primary
            }
          : null,
        diagnosticJustification,
        objectiveRatings: (objectiveRatings || []).map((r) => ({
          id: r.id,
          objectiveId: r.objective_id,
          goalId: r.goal_id,
          objectiveText: r.objective_text || null,
          goalText: r.goal_text || null,
          goalIndex: r.goal_index,
          objectiveIndex: r.objective_index,
          scaleStart: r.scale_start ?? null,
          scalePrevious: r.scale_previous ?? null,
          scaleValue: r.scale_value,
          scaleTarget: r.scale_target_at_rating ?? r.scale_target,
          disposition: r.disposition,
          notes: r.disposition === 'measured' && r.notes ? maybeDecryptNotePayload(r.notes) : null,
          progressLabel: r.progress_label,
          raterKind: r.rater_kind || 'clinician',
          raterLabel: r.rater_label || null,
          dateOfService: r.date_of_service,
          ratedAt: r.rated_at
        })),
        addenda: (await listNoteAddenda(note.id)).map((a) => ({
          id: a.id,
          body: a.body,
          entryKind: a.entry_kind,
          reason: a.entry_reason,
          authorSignedAt: a.author_signed_at,
          createdByUserId: a.created_by_user_id,
          createdAt: a.created_at
        })),
        billingAmendments: []
      }
    }));
  } catch (e) {
    next(e);
  }
};

export const downloadTreatmentSummaryPdf = async (req, res, next) => {
  try {
    const noteId = parseIntValue(req.params.noteId);
    if (!noteId) return res.status(400).json({ error: { message: 'noteId is required' } });
    let note = await ClinicalNote.findById(noteId);
    if (!note || note.is_deleted) return res.status(404).json({ error: { message: 'Note not found' } });
    await ClinicalEligibilityService.ensureAgencyAccess({ reqUser: req.user, agencyId: note.agency_id });
    const requestedAgencyId = req.query?.agencyId;
    if (requestedAgencyId && Number(requestedAgencyId) !== Number(note.agency_id)) return res.status(404).json({ error: { message: 'Note not found in this agency.' } });
    const [[session]] = note.clinical_session_id ? await clinicalPool.execute('SELECT * FROM clinical_sessions WHERE id=? AND agency_id=? AND client_id=?', [note.clinical_session_id, note.agency_id, note.client_id]) : [[{}]];
    if (note.clinical_session_id && !session) throw Object.assign(new Error('The linked clinical encounter is unavailable.'), { status: 409 });
    note = (await getApprovedClinicalContext({ note, session: session || {} })).note;

    let meta = {};
    try {
      meta = typeof note.metadata_json === 'string'
        ? JSON.parse(note.metadata_json || '{}')
        : (note.metadata_json || {});
    } catch {
      meta = {};
    }
    const noteType = String(note.note_type || meta.noteType || '').toUpperCase();
    const toolId = String(meta.toolId || '').toLowerCase();
    if (!noteType.includes('SUMMARY') && !toolId.includes('treatment_summary')) {
      return res.status(400).json({
        error: { message: 'This note is not a treatment summary document' }
      });
    }

    const { default: exportClinicalRecord } = await import('../services/clinicalRecordExport.service.js');
    const result = await exportClinicalRecord(req, { agencyId: note.agency_id, noteId });
    const pdf = result.bytes;
    res.setHeader('Cache-Control', 'no-store');
    const filename = `treatment-summary-${noteId}.pdf`;
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    return res.send(Buffer.from(pdf));
  } catch (e) {
    next(e);
  }
};

export const attachTreatmentSummaryPrintUpload = async (req, res, next) => {
  try {
    const noteId = parseIntValue(req.params.noteId);
    const agencyId = parseIntValue(req.body?.agencyId);
    const phiDocumentId = parseIntValue(req.body?.phiDocumentId);
    if (!noteId || !agencyId || !phiDocumentId) {
      return res.status(400).json({ error: { message: 'noteId, agencyId, and phiDocumentId are required' } });
    }
    const note = await ClinicalNote.findById(noteId);
    if (!note || note.is_deleted) return res.status(404).json({ error: { message: 'Note not found' } });
    await ClinicalEligibilityService.ensureAgencyAccess({ reqUser: req.user, agencyId: note.agency_id });
    if (Number(note.agency_id) !== agencyId) {
      return res.status(400).json({ error: { message: 'agencyId mismatch' } });
    }

    let meta = {};
    try {
      meta = typeof note.metadata_json === 'string'
        ? JSON.parse(note.metadata_json || '{}')
        : (note.metadata_json || {});
    } catch {
      meta = {};
    }
    meta.printUpload = {
      phiDocumentId,
      signedByName: req.body?.signedByName ? String(req.body.signedByName).slice(0, 255) : null,
      attachedAt: new Date().toISOString(),
      attachedByUserId: req.user.id
    };
    meta.digitalShare = {
      ...(meta.digitalShare || {}),
      printUploadPhiDocumentId: phiDocumentId
    };
    await ClinicalNote.updatePayload({
      noteId: note.id,
      metadataJson: meta
    });

    return res.json({
      ok: true,
      noteId: note.id,
      phiDocumentId,
      message: 'Signed treatment summary print upload linked to this document.'
    });
  } catch (e) {
    next(e);
  }
};

const clinicalSignatureHandoff = Symbol('authorized-clinical-signature-handoff');
export async function draftClaimAfterSignature(req, note) {
  // Derive lines from the saved clinical record, not a second browser request.
  // Failed drafts remain visible in the billing desk's missing-claim queue.
  if (!note.clinical_session_id) return;
  // This symbol can only be supplied by the already-authorized signature paths;
  // a public request body cannot impersonate the final clinical signer.
  let code = 200;
  const response = { status(value) { code = value; return this; }, json() { return this; } };
  try {
    await createMedicalClaim({ ...req, [clinicalSignatureHandoff]: true, body: { agencyId: note.agency_id, clientId: note.client_id,
      clinicalSessionId: note.clinical_session_id, clinicalNoteId: note.id } }, response, error => { throw error; });
    if (code >= 400) console.warn('[claim-draft] Signed note awaits billing preparation', { noteId: note.id, status: code });
  } catch {
    console.warn('[claim-draft] Signed note awaits billing preparation', { noteId: note.id });
  }
}

export const reviewClinicalNote = async (req,res,next) => {
  try {
    const agencyId=parseIntValue(req.body?.agencyId);
    await ClinicalEligibilityService.ensureAgencyAccess({reqUser:req.user,agencyId});
    const {completeNonbillableReview}=await import('../services/nonbillableNoteCompletion.service.js');
    return res.json(await completeNonbillableReview({noteId:parseIntValue(req.params.noteId),agencyId,actorUserId:req.user.id,confirmed:req.body.contentReviewConfirmed,expectedHash:req.body.contentHash}));
  }catch(error){next(error);}
};

async function saveSignedIntakeDiagnoses({note, meta, session, actorUserId, db}) {
  const code = String(session?.service_code || meta.serviceCode || '').toUpperCase();
  if (String(note.note_type).toUpperCase() === 'INTAKE') {
    const problem = meta.structuredChart?.presentingProblem ?? meta.narrivaContext?.presentingProblem ?? meta.presentingProblem;
    await publishPresentingProblem({agencyId:note.agency_id,clientId:note.client_id,presentingProblem:problem,actorUserId},db);
  }
  const chart = meta.structuredChart;
  const reviewed = chart?.intakeDiagnoses;
  if (String(note.note_type).toUpperCase() !== 'INTAKE' || !['90791','H0031'].includes(code) || !Array.isArray(reviewed) || !reviewed.length) return [];
  // A collateral / psychosocial assessment can carry a chart diagnosis, but cannot establish a disorder.
  const valid = reviewed.filter(row => row?.icd10_code && (code !== 'H0031' || /^[RZ]/i.test(row.icd10_code)));
  const documentationDate = String(meta.sessionContext?.dateOfService || meta.dateOfService
    || parseObject(session?.metadata_json).serviceDate || '').slice(0, 10);
  const isAdditional = (meta.assessmentContext?.assessmentKind || meta.narrivaContext?.assessmentKind) === 'additional';
  const publish = !isAdditional && /^\d{4}-\d{2}-\d{2}$/.test(documentationDate)
    && await mayPublishChartDiagnoses({ agencyId: note.agency_id,clientId: note.client_id, documentationDate, psychosocial: code === 'H0031' }, db);
  const affectedScope={agencyId:note.agency_id,clientId:note.client_id,actorUserId,documentationDate};
  const before=publish ? (await readClientClinicalContext(affectedScope,db)).diagnoses : [];
  const primary = valid.find(row => Number(row.is_primary) === 1) || valid[0];
  const saved = [];
  for (const row of valid) {
    const icd10Code = String(row.icd10_code).trim().toUpperCase();
    const diagnosis = {
      agencyId: note.agency_id, clientId: note.client_id, createdByUserId: actorUserId,
      clinicalSessionId: note.clinical_session_id, clinicalNoteId: note.id, icd10Code,
      description: row.description, justification: row.justification
    };
    const id = await upsertClinicalDiagnosis(diagnosis, { transaction: db, snapshotOnly: true });
    if (publish && !['R69', 'Z03.89'].includes(icd10Code)) {
      const currentId = await upsertClinicalDiagnosis({ ...diagnosis, setPrimary: row === primary }, { transaction: db, documentationDate });
      if (/^F43\.2/.test(icd10Code) && row.stressorEventMonth) {
        await saveDiagnosisReview({
          agencyId: note.agency_id, clientId: note.client_id, diagnosisId: currentId, actorUserId,
          input: {stressorEventMonth: row.stressorEventMonth, reason: 'Precipitating event month confirmed in the signed assessment.'}
        }, db);
      }
    }
    saved.push({id, icd10Code, primary: row === primary});
  }
  if (publish) {
    const codes = new Set(valid.map(row=>row.icd10_code));
    const clinicalRows=valid.filter(row=>!['R69','Z03.89'].includes(row.icd10_code));
    if (clinicalRows.length) await recordDocumentDiagnoses(affectedScope,before,[...clinicalRows,...before.filter(row=>!codes.has(row.icd10_code))],'signed_intake:'+note.id,db);
  }
  const primaryId = saved.find(row => row.primary)?.id;
  if (primaryId) {
    await db.execute('UPDATE clinical_notes SET primary_diagnosis_id = ? WHERE id = ? AND agency_id = ? AND provider_signed_at IS NULL',
      [primaryId,note.id,note.agency_id]);
    meta.primaryDiagnosisId = primaryId;
  }
  // The diagnosis rows now have chart IDs. The authored text and justification remain the reviewed snapshot.
  const idsByCode = new Map(saved.map(row => [row.icd10Code,row.id]));
  for (const field of ['diagnoses','intakeDiagnoses']) {
    if (Array.isArray(chart[field])) chart[field] = chart[field].map(row => {
      const id = idsByCode.get(String(row?.icd10_code || row?.code || '').toUpperCase());
      return id ? {...row,id} : row;
    });
  }
  return saved;
}

async function reviewSubmittedNote(req,note){
 try{await (await import('../services/narrivaSubmissionReview.service.js')).reviewNarrivaSubmission(req,note);}
 catch{console.warn('[signClinicalNote] Submission review unavailable; signed note preserved.');}
}
async function saveProgressDiagnosisTiming({ note, meta, actorUserId, db }) {
  const diagnoses = meta.structuredChart?.diagnoses;
  if (!Array.isArray(diagnoses)) return;
  for (const row of diagnoses) {
    const code = String(row.icd10_code || row.icd10Code || row.code || '').trim().toUpperCase();
    const month = row.stressorEventMonth;
    if (!/^F43\.2/.test(code) || !/^\d{4}-(?:0[1-9]|1[0-2])$/.test(month || '')) continue;
    const [[current]] = await db.execute(
      `SELECT d.id, (SELECT r.stressor_event_month FROM clinical_diagnosis_reviews r
        WHERE r.diagnosis_id=d.id AND r.agency_id=d.agency_id AND r.client_id=d.client_id ORDER BY r.id DESC LIMIT 1) AS event_month
        FROM clinical_diagnoses d WHERE d.agency_id=? AND d.client_id=? AND d.icd10_code=? AND d.is_active=1
        ORDER BY d.is_primary DESC,d.id DESC LIMIT 1 FOR UPDATE`,
      [note.agency_id,note.client_id,code]
    );
    if (!current || current.event_month === month) continue;
    await saveDiagnosisReview({agencyId:note.agency_id,clientId:note.client_id,diagnosisId:current.id,actorUserId,
      input:{stressorEventMonth:month,reason:'Precipitating event month documented in the signed progress note.'}
    },db);
  }
}

export const signClinicalNote = async (req, res, next) => {
  let signingDb=null;
  try {
    assertClinicalSigner(req.user);
    const noteId = parseIntValue(req.params.noteId);
    signingDb=await clinicalPool.getConnection();
    await signingDb.beginTransaction();
    const [[reference]]=await signingDb.execute('SELECT clinical_session_id,agency_id FROM clinical_notes WHERE id=?',[noteId]);
    if (!reference) throw Object.assign(new Error('Note not found.'),{status:404});
    let [[lockedSession]]=reference.clinical_session_id ? await signingDb.execute('SELECT * FROM clinical_sessions WHERE id=? AND agency_id=? FOR UPDATE',[reference.clinical_session_id,reference.agency_id]) : [[{}]];
    const [rows]=await signingDb.execute('SELECT * FROM clinical_notes WHERE id=? AND agency_id=? FOR UPDATE',[noteId,reference.agency_id]);
    const note = rows?.[0];
    if (!note || note.is_deleted) throw Object.assign(new Error('Note not found.'),{status:404});
    if (Number(note.clinical_session_id || 0)!==Number(reference.clinical_session_id || 0)) throw Object.assign(new Error('The encounter link changed. Reload before signing.'),{status:409});
    if (note.clinical_session_id && !lockedSession) throw Object.assign(new Error('The linked encounter is unavailable.'),{status:409});
    assertNoPendingClinicalServiceChange(lockedSession);
    if (Number(req.body?.agencyId || req.medicalBillingAgencyId || note.agency_id)!==Number(note.agency_id)) throw Object.assign(new Error('Note not found in this agency.'),{status:404});
    await ClinicalEligibilityService.ensureAgencyAccess({ reqUser: req.user, agencyId: note.agency_id });

    let covering = null;
    if (!note.provider_signed_at && req.body?.coveringAttestation) {
      const {coveringNoteAuthority,coveringReviewToken,personalCoveringAttestation}=await import('../services/coveringNoteAttestation.service.js');
      covering = personalCoveringAttestation(await coveringNoteAuthority(req.user,note,lockedSession),req.body.coveringAttestation);
      if (req.body.coveringAttestation.reviewToken!==coveringReviewToken(note,covering,req.body.signingToken)) throw Object.assign(new Error('Reopen this exact note and review the service and writer before attesting.'),{status:409});
      note.covering_rendered_by_user_id = covering.renderingUserId;
    } else if (!note.provider_signed_at && note.covering_rendered_by_user_id) {
      throw Object.assign(new Error('Review the note and record your own covering attestation and basis before signing.'),{status:403});
    } else if (Number(note.provider_signed_by_user_id || note.created_by_user_id) !== Number(req.user.id)) {
      throw Object.assign(new Error('Only the note author can apply the provider signature'),{status:403});
    }
    const intakeWorkSession = {
      service_code: lockedSession?.service_code,
      session_start_at: lockedSession?.scheduled_start_at,
      session_timezone: lockedSession?.source_timezone,
      session_service_date: parseObject(lockedSession?.metadata_json).serviceDate
    };
    if (note.provider_signed_at) {
      await signingDb.commit();signingDb.release();signingDb=null;
      try { const {onSignedNoteCopay}=await import('../services/familyLedger/copayAttendance.js'); await onSignedNoteCopay({agencyId:note.agency_id,noteId:note.id,providerUserId:note.covering_rendered_by_user_id || req.user.id}); } catch { console.warn('[signClinicalNote] Copay attendance needs billing review'); }
      await completeH0002Screening(note, new Date(note.provider_signed_at).toISOString());
      const retryMeta = typeof note.metadata_json === 'string' ? JSON.parse(note.metadata_json) : note.metadata_json;
      if (retryMeta?.source === H0002_SOURCE) await draftClaimAfterSignature(req, note);
      const terminationTodo = await completeNoteAidSigningWorkflow(note);
      const intakePlanTodo = await createIntakePlanTodo({ ...note, ...intakeWorkSession });
      await reviewSubmittedNote(req,note);
      const achievementTasks = !retryMeta?.treatmentPlanException || retryMeta.treatmentPlanException.planId
        ? await queueSignedObjectiveAchievements(note) : [];
      return res.json({ ok: true, noteId, signedAt: note.provider_signed_at, needsSupervisorCosign: retryMeta?.supervisorQueue?.status === 'awaiting_supervisor' && !note.supervisor_cosigned_at, terminationTodo, intakePlanTodo, achievementTasks });
    }
    const sourceMeta=parseObject(note.metadata_json);
    lockedSession = await withBookedServiceLocation(lockedSession, sourceMeta);
    const sessionMeta = parseObject(lockedSession?.metadata_json);
    const delivery = sourceMeta.sessionContext?.modality || sourceMeta.narrivaContext?.modality
      || (sessionMeta.scheduledAudioOnly ? 'phone' : '');
    const audioReason = sourceMeta.sessionContext?.audioOnlyReason;
    if (delivery === 'phone' && (typeof audioReason !== 'string' || !audioReason.trim() || audioReason.length > 2000)) {
      throw Object.assign(new Error('Document why audio only was used in the clinical note before signing.'), { status: 400 });
    }
    let verifiedProgressDay;
    if(isProgressClinicalNote(note,sourceMeta) || fullProgressNoteRequiresSession({toolId:sourceMeta.toolId,
      serviceCode:sourceMeta.serviceCode || lockedSession?.service_code,noteKind:note.note_type || sourceMeta.noteType})) {
      assertActualProgressSessionSnapshot(lockedSession,{providerUserId:covering?.renderingUserId || req.user.id});
      verifiedProgressDay = progressNoteServiceDate(lockedSession, sourceMeta);
    }
    if (!req.body?.signingToken || req.body.signingToken!==clinicalNoteSnapshotHash(note,lockedSession || {})) throw Object.assign(new Error('This draft or its service context changed. Reload and review the current version before signing.'),{status:409});
    const accurate = req.body?.accurateAndComplete === true || req.body?.accurateAndComplete === 'true';
    const necessary =
      req.body?.medicalNecessityAttested === true || req.body?.medicalNecessityAttested === 'true';
    const terminationNote = String(note.note_type).toUpperCase() === 'TERMINATION';
    const contentReviewOnly=isNonBillableDocument(note);
    if (!contentReviewOnly && (sourceMeta.serviceCode || lockedSession?.service_code || isProgressClinicalNote(note, sourceMeta))) {
      assertSigningLocation(note, lockedSession || {});
    }
    const contentReviewed = req.body?.contentReviewConfirmed === true;
    if (!accurate || (contentReviewOnly ? !contentReviewed : !necessary)) {
      throw Object.assign(new Error(contentReviewOnly ? 'Accuracy and content review attestations are required to sign this non-billable document.' : 'Accuracy and medical necessity attestations are required to sign.'),{status:400});
    }

    if (note.clinical_session_id) {
      const screenSession=lockedSession;
      if (Number(screenSession.client_id)!==Number(note.client_id)) throw Object.assign(new Error('The encounter client changed.'),{status:409});
      const screenMeta = typeof screenSession?.metadata_json === 'string' ? JSON.parse(screenSession.metadata_json) : screenSession?.metadata_json;
      const noteMeta = typeof note.metadata_json === 'string' ? JSON.parse(note.metadata_json) : note.metadata_json;
      if (noteMeta?.serviceCode === 'H0002') assertServiceDetailsComplete(note,screenSession || {});
      if (screenMeta?.source === H0002_SOURCE && noteMeta?.source !== H0002_SOURCE) throw Object.assign(new Error('Use the digital screening review to sign this encounter.'),{status:409});
    }
    if (parseObject(note.metadata_json).source === H0002_SOURCE) await validateCurrentScreeningSourceForSignature(note);
    validateScreeningSignature(note);
    if(parseObject(note.metadata_json).source===H0002_SOURCE) {
      const coverage=await clientPrimaryCoverage({clientId:note.client_id,agencyId:note.agency_id,dateOfService:parseObject(note.metadata_json).dateOfService});
      if(!coverage.medicaid) throw Object.assign(new Error(coverage.reason+' Close the H0002 task without signing; this workflow is Medicaid only.'),{status:409});
    }
    await assertNarrivaRiskBeforeSignature(note);
    const plain = maybeDecryptNotePayload(note.note_payload);
    const hash = contentHash(plain);
    const meta = { ...sourceMeta };
    if (verifiedProgressDay) meta.dateOfService = verifiedProgressDay;

    if (terminationNote && meta.termination) {
      validateTermination(meta.termination);
      validateTerminationContent(plain);
    }
    if (meta.interactiveComplexityPending) return res.status(400).json({ error: { message: 'Complete the interactive complexity justification before signing.' } });
    if (meta.treatmentRecommendation === 'terminate' && !terminationNote && !['now', 'after_progress', 'later'].includes(meta.terminationNextStep)) {
      return res.status(400).json({ error: { message: 'Choose when to write the termination note before signing.' } });
    }

    delete meta.treatmentPlanException;
    delete meta.acknowledgePlanException;
    if (isProgressClinicalNote(note, meta)) {
      if (clinicalServiceRequirements({ serviceCode: meta.underlyingServiceCode || meta.serviceCode || lockedSession?.service_code }).requireExistingGoals) {
        meta.treatmentPlanEligibility = await assertEncounterTreatmentPlanEligibility({
          agencyId: note.agency_id,
          clientId: note.client_id,
          providerUserId: covering?.renderingUserId || note.created_by_user_id,
          dateOfService: verifiedProgressDay,
          referencePlanId: Number(meta.selectedTreatmentPlanId) || null,
          acknowledgePlanException: req.body?.acknowledgePlanException === true
        });
        meta.treatmentPlanId = meta.treatmentPlanEligibility.pendingPlanId
          || (meta.treatmentPlanEligibility.eligible ? meta.treatmentPlanEligibility.planId : null);
        if (meta.treatmentPlanEligibility.exceptionAcknowledged) {
          meta.treatmentPlanException = {
            acknowledgedByUserId: req.user.id,
            acknowledgedAt: new Date().toISOString(),
            dateOfService: verifiedProgressDay,
            code: meta.treatmentPlanEligibility.code,
            planId: meta.treatmentPlanEligibility.pendingPlanId || null,
            statement: meta.treatmentPlanEligibility.pendingPlanId
              ? 'I acknowledge that this plan is awaiting supervisor approval and choose to use it to document this visit.'
              : 'I acknowledge that this visit has no eligible approved treatment plan, including any required supervisor cosignature.'
          };
        }
      }
      if (!note.primary_diagnosis_id && !meta.primaryDiagnosisId) {
        meta.flags = { ...(meta.flags || {}), missingDiagnosis: true };
      }
    }

    let signerLabel = null;
    try {
      const pool = (await import('../config/database.js')).default;
      const [userRows] = await pool.execute(
        `SELECT id, first_name, last_name, credential
         FROM users WHERE id = ? LIMIT 1`,
        [Number(req.user.id)]
      );
      const u = userRows?.[0];
      if (u) {
        const name = [u.first_name, u.last_name].filter(Boolean).join(' ').trim();
        const creds = String(u.credential || '').trim();
        let licenseLine = '';
        try {
          const [infoRows] = await pool.execute(
            `SELECT uifd.field_key, uiv.value
             FROM user_info_values uiv
             JOIN user_info_field_definitions uifd ON uifd.id = uiv.field_definition_id
             WHERE uiv.user_id = ?
               AND uifd.field_key IN (
                 'provider_credential_license_type_number',
                 'license_type_number',
                 'license_type_and_number',
                 'license_number'
               )
             ORDER BY uiv.id DESC
             LIMIT 4`,
            [Number(req.user.id)]
          );
          const hit = (infoRows || []).find((r) => String(r.value || '').trim());
          if (hit?.value) licenseLine = String(hit.value).trim();
        } catch {
          // optional profile field
        }
        const parts = [name];
        const signingNpi = await providerBillingNpi({ agencyId: note.agency_id, userId: req.user.id });
        if (signingNpi) parts.push(`NPI ${signingNpi}`);
        if (creds) parts.push(creds);
        if (licenseLine) {
          const looksLabeled = /license/i.test(licenseLine);
          parts.push(looksLabeled ? licenseLine : `License ${licenseLine}`);
        }
        signerLabel = parts.filter(Boolean).join(', ');
      }
    } catch {
      signerLabel = null;
    }

    const signedAtIso = new Date().toISOString();
    const attestationStatement = covering
      ? `${signerLabel || 'Covering clinician'} reviewed and signed this note for the encounter rendered by clinician #${covering.renderingUserId}. Original writer #${covering.writerUserId}. Basis for attestation: ${covering.basis}`
      : contentReviewOnly
      ? `${signerLabel || 'Provider'} signed this clinical document and confirmed that the reviewed content is accurate and complete on ${formatAttestationClock(signedAtIso)}.`
      : signerLabel
      ? `${signerLabel}, signed this note and declared this information to be accurate and complete and marked the note as medically necessary on ${formatAttestationClock(signedAtIso)}.`
      : `Provider signed this note and declared this information to be accurate and complete and marked the note as medically necessary on ${formatAttestationClock(signedAtIso)}.`;

    meta.attestation = {
      ...(meta.attestation || {}),
      covering,
      accurateAndComplete: true,
      medicallyNecessary: !contentReviewOnly,
      contentReviewConfirmed: contentReviewOnly ? true : meta.attestation?.contentReviewConfirmed,
      finalCopyReviewed: true,
      attestedAt: signedAtIso,
      attestedByUserId: req.user.id,
      signerLabel,
      statement: attestationStatement,
      ...clinicalSignatureEvidence(req)
    };
    const documentationPolicy = await resolveNoteDocumentationPolicy(note,pool,signingDb);
    const nonBillable = isNonBillableDocument(note);
    delete meta.attestation.unknownIntakeEvent;
    if (!nonBillable) {
      const policy = await assertClientDiagnosisPolicy({ intakeAcknowledgedCodes:req.body?.acknowledgedEventMonths, progressSignature:isProgressClinicalNote(note,meta), agencyId: note.agency_id, clientId: note.client_id, providerUserId: note.covering_rendered_by_user_id || note.provider_signed_by_user_id || note.created_by_user_id || lockedSession?.provider_user_id, serviceCode: lockedSession?.service_code || meta.serviceCode, dateOfService: meta.dateOfService || parseObject(lockedSession?.metadata_json).serviceDate, note });
      if (policy?.acknowledgedCodes?.length) meta.attestation.unknownIntakeEvent = {
        codes:policy.acknowledgedCodes, acknowledgedByUserId:req.user.id, acknowledgedAt:signedAtIso
      };
    }
    if (!nonBillable && isProgressClinicalNote(note,meta)) {
      if (meta.structuredChart?.diagnosisChange?.publish) {
        await requireStaffCareEligibility(req.user.id,note.agency_id);
        await publishProgressDiagnosisChange({note,chart:meta.structuredChart,actorUserId:req.user.id,confirmed:req.body?.confirmDiagnosisUpdate},signingDb);
      } else if (!meta.structuredChart?.diagnosisChange) {
        await saveProgressDiagnosisTiming({note,meta,actorUserId:req.user.id,db:signingDb});
      }
    }
    const savedIntakeDiagnoses = await saveSignedIntakeDiagnoses({note,meta,session:lockedSession,actorUserId:req.user.id,db:signingDb});
    const mandatoryTypes = nonBillable ? await requiredDocumentReviewTypes(note.agency_id, note.client_id, note.created_at) : [];
    const noteType = normalizeNoteType(note.note_type || meta.noteType);
    const wantsReview = hasClinicalAmendments(note) || (nonBillable
      ? mandatoryTypes.includes(noteType) || documentationPolicy.nonBillableReview === 'all' ||
        (documentationPolicy.nonBillableReview === 'selected' && documentationPolicy.noteTypes.includes(noteType))
      : documentationPolicy.cosignTiming !== 'clinical_optional');
    const supervisor = wantsReview && documentationPolicy.supervisorUserId ? { supervisor_id: documentationPolicy.supervisorUserId } : null;
    // Billability describes the service. Submission timing is evaluated separately for each payer.
    const isBillable = !nonBillable;
    meta.supervisionPolicyAtSignature = { version: documentationPolicy.version, supervisorUserId: documentationPolicy.supervisorUserId, cosignTiming: documentationPolicy.cosignTiming, cosignDueDays: documentationPolicy.cosignDueDays };
    if (supervisor) markSupervisorQueue(meta,note,supervisor.supervisor_id,'awaiting_supervisor');
    else if (!nonBillable && documentationPolicy.cosignTiming === 'clinical_optional') delete meta.supervisorQueue;
    const [signedUpdate]=await signingDb.execute(
      `UPDATE clinical_notes
       SET provider_signed_at = NOW(),
           is_billable = ?,
           provider_signed_by_user_id = ?,
           content_hash = ?,
           metadata_json = ?,
           ${covering ? 'covering_rendered_by_user_id = ?,' : ''}
           updated_at = CURRENT_TIMESTAMP
       WHERE id = ? AND provider_signed_at IS NULL`,
      [isBillable ? 1 : 0, req.user.id, hash, JSON.stringify(meta), ...(covering ? [covering.renderingUserId] : []), noteId]
    );
    if (signedUpdate.affectedRows!==1) throw Object.assign(new Error('This version has already changed or been signed. Reload before continuing.'),{status:409});
    const [[persisted]]=await signingDb.execute('SELECT * FROM clinical_notes WHERE id=? AND agency_id=?',[note.id,note.agency_id]);
    const originalRevision=await ensureOriginalRevision({db:signingDb,note:persisted,session:lockedSession || {},actorUserId:req.user.id,signatureEvent:true,responsibleSupervisorUserId:supervisor?.supervisor_id || null,requiresSupervisorCosign:!!supervisor});
    await signingDb.commit();signingDb.release();signingDb=null;
    queueCommittedClinicalSourceChange({ agencyId: note.agency_id, clientId: note.client_id, sourceKind: 'note', sourceId: noteId });
    if (savedIntakeDiagnoses.length) {
      try {
        await logNoteAidChartEvent(req,{clientId:note.client_id,agencyId:note.agency_id,action:'clinical_intake_diagnoses_signed',
          metadata:{noteId,revisionId:originalRevision.id,diagnosisIds:savedIntakeDiagnoses.map(row=>row.id)}});
      } catch { console.warn('[signClinicalNote] Intake diagnosis audit delivery needs review'); }
    }
    if (note.clinical_session_id && !nonBillable) {
      try {
        const { attachSignedSessionToClaim } = await import('../services/sessionClaimWindow.service.js');
        await attachSignedSessionToClaim({ agencyId: note.agency_id, sessionId: note.clinical_session_id, noteId });
      } catch (error) {
        console.warn('[session-claim] signed note was not attached', error?.message || error);
      }
    }
    Object.assign(note,persisted);
    const queueSynchronized=!supervisor || await synchronizeSupervisorQueue(note,meta.supervisorQueue);
    try {
      const { completeSessionNoteTasksForSession } = await import(
        '../services/sessionDocumentationTask.service.js'
      );
      let officeEventId = null;
      let clinicalSessionId = note.clinical_session_id || null;
      try {
        const meta =
          typeof note.metadata_json === 'string'
            ? JSON.parse(note.metadata_json)
            : note.metadata_json || {};
        officeEventId = meta?.officeEventId || null;
      } catch {
        // ignore
      }
      if (clinicalSessionId && !officeEventId) {
        const [sess] = await clinicalPool.execute(
          `SELECT office_event_id FROM clinical_sessions WHERE id = ? LIMIT 1`,
          [clinicalSessionId]
        );
        officeEventId = sess?.[0]?.office_event_id || null;
      }
      await completeSessionNoteTasksForSession({
        officeEventId,
        clinicalSessionId,
        clientId: note.client_id
      });
    } catch (bridgeErr) {
      console.warn('[signClinicalNote] session note task complete failed', bridgeErr?.message || bridgeErr);
    }
    const usedPlanGoals = !meta.treatmentPlanException || !!meta.treatmentPlanException.planId;
    if (usedPlanGoals) {
      try {
        await ClinicalTreatmentObjectiveRating.linkToClinicalNote({
          agencyId: note.agency_id,
          clientId: note.client_id,
          clinicalNoteId: noteId,
          ratedByUserId: note.created_by_user_id,
          draftId: meta.draftId || null,
          dateOfService: meta.dateOfService || null
        });
      } catch (error) {
        console.warn('[signClinicalNote] objective rating link failed', error?.message || error);
      }
    }
    const achievementTasks = usedPlanGoals ? await queueSignedObjectiveAchievements(persisted) : [];
    // Imported service tasks have no calendar completion action. A signed service
    // note attests to the encounter; never revive a canceled/no-show encounter.
    if (!nonBillable && note.clinical_session_id) {
      await clinicalPool.execute(`UPDATE clinical_sessions SET encounter_status='completed'
        WHERE id=? AND agency_id=? AND client_id=? AND encounter_status='scheduled'
          AND JSON_UNQUOTE(JSON_EXTRACT(metadata_json,'$.source'))='note_aid_todo_import'
          AND JSON_UNQUOTE(JSON_EXTRACT(metadata_json,'$.serviceDate')) <= ?`,
      [note.clinical_session_id,note.agency_id,note.client_id,new Intl.DateTimeFormat('en-CA',{timeZone:'America/Denver',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date())]);
    }
    await completeH0002Screening({ ...note, metadata_json: meta }, signedAtIso);
    const terminationTodo = await completeNoteAidSigningWorkflow({ ...note, provider_signed_at: signedAtIso, metadata_json: meta });
    const intakePlanTodo = await createIntakePlanTodo({ ...persisted, ...intakeWorkSession });
    if (!nonBillable) await draftClaimAfterSignature(req, note);
    try { const {onSignedNoteCopay}=await import('../services/familyLedger/copayAttendance.js'); await onSignedNoteCopay({agencyId:note.agency_id,noteId:note.id,providerUserId:note.covering_rendered_by_user_id || req.user.id}); } catch { console.warn('[signClinicalNote] Copay attendance needs billing review'); }
    try {
      const {reconcileClientEnrollmentStatus}=await import('../services/clientEnrollmentStatus.service.js');
      await reconcileClientEnrollmentStatus({clientId:note.client_id,agencyId:note.agency_id,actorUserId:req.user.id});
    } catch (error) { console.warn('[signClinicalNote] enrollment status needs reconciliation', error.code || 'RECONCILIATION_PENDING'); }
    await reviewSubmittedNote(req,{...persisted,clinical_version_id:originalRevision.id});
    return res.json({ ok: true, noteId, contentHash: hash, signedAt: persisted.provider_signed_at, needsSupervisorCosign: !!supervisor, providerSignature:{actorUserId:req.user.id,signerLabel:signerLabel || `Account ${req.user.id}`,signedAt:persisted.provider_signed_at,revisionId:originalRevision.id,contentHash:originalRevision.content_hash,evidence:{ipAddressRecorded:!!meta.attestation.ipAddress,userAgentRecorded:!!meta.attestation.userAgent}}, revisionId: originalRevision.id, revisionContentHash: originalRevision.content_hash, queueSynchronizationPending: !queueSynchronized, terminationTodo, intakePlanTodo, achievementTasks });
  } catch (e) {
    if (signingDb) { await signingDb.rollback(); signingDb.release(); signingDb=null; }
    next(e);
  } finally { if (signingDb) { try { await signingDb.rollback(); } finally { signingDb.release(); } } }
};

function supervisorSignatureReceipt(note){
 const evidence=parseObject(note.metadata_json).supervisorCosign || {};
 return {cosignedAt:note.supervisor_cosigned_at,cosignedByUserId:note.supervisor_cosigned_by_user_id,
  signerLabel:evidence.signerLabel || null,statement:evidence.statement || null,contentHash:evidence.contentHash || null,
  evidence:{ipAddressRecorded:!!evidence.ipAddress,userAgentRecorded:!!evidence.userAgent}};
}
export const cosignClinicalNote = async (req, res, next) => {
  let cosignDb;
  try {
    assertClinicalSigner(req.user);
    const noteId = parseIntValue(req.params.noteId);
    const [rows] = await clinicalPool.execute(`SELECT * FROM clinical_notes WHERE id = ? LIMIT 1`, [noteId]);
    const note = rows?.[0];
    if (!note || note.is_deleted) return res.status(404).json({ error: { message: 'Note not found' } });
    if (Number(req.body.agencyId || req.medicalBillingAgencyId) !== Number(note.agency_id)) return res.status(404).json({error:{message:'Note not found in this agency.'}});
    await ClinicalEligibilityService.ensureAgencyAccess({ reqUser: req.user, agencyId: note.agency_id });
    if (!note.provider_signed_at) {
      return res.status(400).json({ error: { message: 'Provider must sign before supervisor cosign' } });
    }

    if (Number(req.user.id) === Number(note.provider_signed_by_user_id || note.created_by_user_id)) return res.status(403).json({error:{message:'The note author cannot provide their own supervisor cosignature.'}});
    const documentationPolicy = await resolveNoteDocumentationPolicy(note);
    if (!documentationPolicy.supervisorUserId || Number(documentationPolicy.supervisorUserId) !== Number(req.user.id)) {
      return res.status(403).json({ error: { message: 'Only the assigned responsible supervisor can cosign this note' } });
    }
    cosignDb = await clinicalPool.getConnection();
    await cosignDb.beginTransaction();
    if (note.clinical_session_id) {
      await cosignDb.execute('SELECT id FROM clinical_sessions WHERE id=? AND agency_id=? FOR UPDATE',[note.clinical_session_id,note.agency_id]);
      await cosignDb.execute('SELECT id FROM clinical_claims WHERE clinical_session_id=? AND agency_id=? ORDER BY id FOR UPDATE',[note.clinical_session_id,note.agency_id]);
    }
    await cosignDb.execute('SELECT id FROM clinical_notes WHERE id = ? AND agency_id = ? FOR UPDATE',[noteId,note.agency_id]);
    await cosignDb.execute('SELECT id FROM clinical_note_addenda WHERE clinical_note_id = ? AND agency_id = ? FOR UPDATE',[noteId,note.agency_id]);
    const current = await loadReviewDocument({ agencyId:note.agency_id, providerUserId:noteServiceProviderId(note) }, 'note', noteId, cosignDb);
    Object.assign(note,current.row);
    const [[liveReviewSession]] = note.clinical_session_id ? await cosignDb.execute('SELECT * FROM clinical_sessions WHERE id=? AND agency_id=?',[note.clinical_session_id,note.agency_id]) : [[{}]];
    assertNoPendingClinicalServiceChange(liveReviewSession);
    const originalRevision = await ensureOriginalRevision({db:cosignDb,note,session:liveReviewSession || {}});
    const approvedContext=await getApprovedClinicalContext({note,session:liveReviewSession || {}},cosignDb);
    if (Number(approvedContext.note.clinical_version_number)>1) throw Object.assign(new Error('Use the signature actions on the amended version. The original signatures remain on file.'),{status:409});
    Object.assign(note,approvedContext.note);
    const reviewSession=approvedContext.session;
    current.hash=originalRevision.content_hash;
    if (await hasPendingRevision({noteId,agencyId:note.agency_id},cosignDb)) throw Object.assign(new Error('Sign the pending amended version from version history. The original signature remains on file.'),{status:409});
    if (Number((await resolveNoteDocumentationPolicy(note,pool,cosignDb)).supervisorUserId) !== Number(req.user.id)) throw Object.assign(new Error('The responsible supervisor changed. Refresh the note.'),{status:403});
    if (note.supervisor_cosigned_at) {
      await cosignDb.commit();
      cosignDb.release(); cosignDb = null;
      if (!isNonBillableDocument(note)) await draftClaimAfterSignature(req, note);
      return res.json({ok:true,noteId,cosignedAt:note.supervisor_cosigned_at,supervisorCosign:supervisorSignatureReceipt(note),revisionId:originalRevision.id,isBillable:!isNonBillableDocument(note)});
    }
    if (req.body.reviewSnapshotToken !== reviewSnapshotToken(note,reviewSession || {})) throw Object.assign(new Error('The review details changed. Open the current note before approval.'),{status:409});
    if (hasCurrentSupervisorCosign(note, documentationPolicy.supervisorUserId, current.hash)) {
      await cosignDb.commit();
      return res.json({ ok:true,noteId,cosignedAt:note.supervisor_cosigned_at,supervisorCosign:supervisorSignatureReceipt(note),isBillable:!isNonBillableDocument(note) });
    }
    if (current.hash !== req.body.contentHash || req.body.reviewedAndApproved !== true) throw Object.assign(new Error('Read the current note and addenda and attest approval before cosigning.'),{status:409});
    await assertNarrivaRiskBeforeSignature(note);
    const quickReview = req.body.quickSign === true
      ? await (await import('../services/narrivaReview.service.js')).assertNarrivaQuickSign({
          user: req.user, noteId, agencyId: note.agency_id, reviewId: req.body.narrivaReviewId, clinicalDb: cosignDb
        })
      : null;
    let meta = {};
    try {
      meta =
        typeof note.metadata_json === 'string'
          ? JSON.parse(note.metadata_json || '{}')
          : note.metadata_json || {};
    } catch {
      meta = {};
    }

    if (pendingServiceDetails(meta)) throw Object.assign(new Error('Preserve the pending service corrections in an amended version, then sign that version. The original note cannot be overwritten.'),{status:409});

    const nonBillable = isNonBillableDocument(note);
    if (!nonBillable && Number(note.is_billable)!==1) throw Object.assign(new Error('This historical service note is marked non-billable. Create and sign an amended version for billing review; its original signed classification stays on file.'),{status:409});
    let signerLabel = null;
    try {
      const pool = (await import('../config/database.js')).default;
      const [userRows] = await pool.execute(
        `SELECT id, first_name, last_name, credential
         FROM users WHERE id = ? LIMIT 1`,
        [Number(req.user.id)]
      );
      const u = userRows?.[0];
      if (u) {
        const name = [u.first_name, u.last_name].filter(Boolean).join(' ').trim();
        const creds = String(u.credential || '').trim();
        let licenseLine = '';
        try {
          const [infoRows] = await pool.execute(
            `SELECT uifd.field_key, uiv.value
             FROM user_info_values uiv
             JOIN user_info_field_definitions uifd ON uifd.id = uiv.field_definition_id
             WHERE uiv.user_id = ?
               AND uifd.field_key IN (
                 'provider_credential_license_type_number',
                 'license_type_number',
                 'license_type_and_number',
                 'license_number'
               )
             ORDER BY uiv.id DESC
             LIMIT 4`,
            [Number(req.user.id)]
          );
          const hit = (infoRows || []).find((r) => String(r.value || '').trim());
          if (hit?.value) licenseLine = String(hit.value).trim();
        } catch {
          // optional
        }
        const parts = [name];
        if (creds) parts.push(creds);
        if (licenseLine) {
          const looksLabeled = /license/i.test(licenseLine);
          parts.push(looksLabeled ? licenseLine : `License ${licenseLine}`);
        }
        signerLabel = parts.filter(Boolean).join(', ');
      }
    } catch {
      signerLabel = null;
    }

    assertNoUnresolvedChanges(meta);
    if (!nonBillable) {
      assertSigningLocation(note, reviewSession || {});
      assertServiceDetailsComplete(note, reviewSession || {});
      await assertClientDiagnosisPolicy({ intakeAcknowledgedCodes:meta.attestation?.unknownIntakeEvent?.codes, progressSignature:isProgressClinicalNote(note,meta), agencyId: note.agency_id, clientId: note.client_id, providerUserId: note.covering_rendered_by_user_id || note.provider_signed_by_user_id || note.created_by_user_id || reviewSession?.provider_user_id, serviceCode: reviewSession?.service_code || meta.serviceCode, dateOfService: meta.dateOfService || parseObject(reviewSession?.metadata_json).serviceDate, note });
    }
    const cosignedAtIso = new Date().toISOString();
    const approvalPurpose = nonBillable ? 'clinical documentation' : 'clinical documentation and documented services for billing review';
    const statement = signerLabel
      ? `${signerLabel}, reviewed and signed this note and all attached amendments/addenda and approved their ${approvalPurpose} under their license on ${formatAttestationClock(cosignedAtIso)}.`
      : `Supervisor reviewed and signed this note and all attached amendments/addenda and approved their ${approvalPurpose} on ${formatAttestationClock(cosignedAtIso)}.`;

    if (req.body.supervisorRequest) {
      const {message,correction}=req.body.supervisorRequest;
      const reviewRequest=appendReviewRequest(meta,{action:correction?'changes_needed':'review_acknowledge',message,correction,
        allowDocumentationAddendum:Boolean(correction),actorUserId:req.user.id,contentHash:current.hash});
      reviewRequest.revisionId=originalRevision.id;
      reviewRequest.revisionContentHash=originalRevision.content_hash;
      await cosignDb.execute(`INSERT INTO clinical_note_revision_audit
        (clinical_note_id,agency_id,revision_id,event_type,actor_user_id,content_hash,event_json) VALUES(?,?,?,?,?,?,?)`,
        [note.id,note.agency_id,originalRevision.id,'review_requested',req.user.id,originalRevision.content_hash,
          JSON.stringify({requestId:reviewRequest.id,action:reviewRequest.action,resolutionMode:reviewRequest.resolutionMode})]);
    }
    if (meta.supervisorCosign) meta.supervisorCosignHistory = [...(meta.supervisorCosignHistory || []),meta.supervisorCosign];
    const queueMarker = markSupervisorQueue(meta,note,req.user.id,'signed');
    meta.supervisorCosign = {
      ...(meta.supervisorCosign || {}),
      contentHash: current.hash,
      reviewedAndApproved: true,
      signatureMethod: quickReview ? 'narriva_quick_sign' : 'standard',
      narrivaReview: quickReview ? {
        reviewId: quickReview.id, rulesVersion: quickReview.rulesVersion,
        sourceHash: quickReview.sourceHash, revisionId: originalRevision.id, contentHash: current.hash
      } : null,
      cosignedAt: cosignedAtIso,
      cosignedByUserId: req.user.id,
      signerLabel,
      statement,
      ...clinicalSignatureEvidence(req)
    };

    await cosignDb.execute(
      `UPDATE clinical_notes
       SET supervisor_cosigned_at = NOW(),
           supervisor_cosigned_by_user_id = ?,
           metadata_json = ?,
           updated_at = CURRENT_TIMESTAMP
       WHERE id = ? AND supervisor_cosigned_at IS NULL`,
      [req.user.id, JSON.stringify(meta), noteId]
    );
    const [[persistedCosign]]=await cosignDb.execute('SELECT * FROM clinical_notes WHERE id=? AND agency_id=?',[noteId,note.agency_id]);
    await appendOriginalSignature({db:cosignDb,note:persistedCosign,session:reviewSession || {},actorUserId:req.user.id,expectedContentHash:originalRevision.content_hash,expectedEntryManifestHash:req.body.expectedEntryManifestHash});
    await cosignDb.commit();
    cosignDb.release(); cosignDb = null;
    queueCommittedClinicalSourceChange({ agencyId: note.agency_id, clientId: note.client_id, sourceKind: 'note', sourceId: noteId });
    const queueSynchronized = await synchronizeSupervisorQueue({...note,supervisor_cosigned_at:cosignedAtIso},queueMarker);
    if (!nonBillable) await draftClaimAfterSignature(req, persistedCosign);
    return res.json({ ok: true, noteId, cosignedAt: cosignedAtIso, supervisorCosign:supervisorSignatureReceipt(persistedCosign), isBillable: !nonBillable, queueSynchronizationPending:!queueSynchronized });
  } catch (e) {
    if(cosignDb) { await cosignDb.rollback(); cosignDb.release(); cosignDb=null; }
    next(e);
  } finally { cosignDb?.release(); }
};

export const listNotesForSigning = async (req, res, next) => {
  try {
    const agencyId = parseIntValue(req.query.agencyId);
    if (!agencyId) return res.status(400).json({ error: { message: 'agencyId is required' } });
    await ClinicalEligibilityService.ensureAgencyAccess({ reqUser: req.user, agencyId });
    const mode = String(req.query.mode || 'cosign').toLowerCase();
    let sql = `
      SELECT id, clinical_session_id, client_id, title, note_type, provider_signed_at, supervisor_cosigned_at,
             is_billable, created_by_user_id, provider_signed_by_user_id, created_at, metadata_json,
             (SELECT COUNT(*) FROM clinical_note_addenda a WHERE a.clinical_note_id=n.id AND a.agency_id=n.agency_id) AS addendum_count
      FROM clinical_notes n
      WHERE agency_id = ? AND is_deleted = 0`;
    if (mode === 'unsigned') {
      sql += ` AND provider_signed_at IS NULL AND COALESCE(content_review_source,'') <> 'provider_review'`;
    } else {
      sql += ` AND provider_signed_at IS NOT NULL AND supervisor_cosigned_at IS NULL
        AND NOT EXISTS (SELECT 1 FROM clinical_note_revision_heads h WHERE h.clinical_note_id=n.id AND h.agency_id=n.agency_id AND (h.pending_revision_id IS NOT NULL OR h.effective_revision_id<>h.original_revision_id))`;
    }
    sql += ` ORDER BY created_at DESC LIMIT 200`;
    const [rows] = await clinicalPool.execute(sql, [agencyId]);
    const notes=[];
    const revisionWork = await listPendingRevisionWork({agencyIds:[agencyId],actorUserId:req.user.id});
    const pendingIds = new Set(revisionWork.map(item=>Number(item.clinicalNoteId)));
    for (const row of rows || []) {
      if (pendingIds.has(Number(row.id))) continue;
      if (mode !== 'unsigned') {
        if ((parseObject(row.metadata_json).reviewRequests || []).some(r=>r.action==='changes_needed'&&!r.resolvedAt)) continue;
        const policy = await resolveNoteDocumentationPolicy({ ...row, agency_id: agencyId });
        if (Number(policy.supervisorUserId) !== Number(req.user.id)) continue;
        const requiredTypes = isNonBillableDocument(row) ? await requiredDocumentReviewTypes(agencyId,row.client_id,row.created_at) : [];
        if (!documentReviewRequirement(row,policy,requiredTypes).reviewRequested) continue;
      }
      const {metadata_json,...note}=row;
      notes.push(note);
    }
    for (const item of revisionWork.filter(item=>mode==='unsigned' ? item.nextAction==='author_sign' : item.nextAction==='supervisor_sign')) {
      notes.push({id:item.clinicalNoteId,agency_id:item.agencyId,client_id:item.clientId,title:item.title,created_by_user_id:item.providerUserId,provider_signed_by_user_id:item.providerUserId,created_at:item.createdAt,clinical_revision_id:item.revisionId,revision_number:item.revisionNumber,revision_status:item.status,revision_action:item.nextAction,metadata:{dateOfService:item.dateOfService,serviceCode:item.serviceCode}});
    }
    return res.json({ notes });
  } catch (e) {
    next(e);
  }
};

export const upsertDiagnosis = async (req, res, next) => {
  try {
    const agencyId = parseIntValue(req.body.agencyId);
    const clientId = parseIntValue(req.body.clientId);
    const concernKind = String(req.body.concernKind || req.body.concern_kind || 'clinical')
      .trim()
      .toLowerCase() === 'learning_concern'
      ? 'learning_concern'
      : 'clinical';
    let code = String(req.body.icd10Code || req.body.icd10_code || '').trim().toUpperCase();
    const description = req.body.description ? String(req.body.description).trim().slice(0, 500) : null;
    if (!code && concernKind === 'learning_concern' && description) {
      const slug = description.toUpperCase().replace(/[^A-Z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 12);
      code = `LC-${slug || Date.now().toString(36).toUpperCase()}`.slice(0, 16);
    }
    if (!agencyId || !clientId || !code) {
      return res.status(400).json({
        error: { message: 'agencyId, clientId, and icd10Code (or learning description) are required' }
      });
    }
    await ClinicalEligibilityService.ensureAgencyAccess({ reqUser: req.user, agencyId });

    const isPrimary = !!req.body.isPrimary;
    const justification = req.body.justification ? String(req.body.justification).trim() : null;

    const id = await upsertClinicalDiagnosis({
      agencyId,
      clientId,
      icd10Code: code,
      description,
      justification,
      createdByUserId: req.user.id,
      clinicalSessionId: parseIntValue(req.body.clinicalSessionId),
      clinicalNoteId: parseIntValue(req.body.clinicalNoteId),
      setPrimary: isPrimary,
      externalDiagnosis:req.body.externalDiagnosis || null,
      concernKind
    }, {documentationDate:new Date().toISOString().slice(0,10)});
    await touchClinicalContext({agencyId,clientId,actorUserId:req.user.id});
    await logNoteAidChartEvent(req,{agencyId,clientId,action:req.body.externalDiagnosis?'external_diagnosis_recorded':'clinical_diagnosis_updated',metadata:{diagnosisId:id,icd10Code:code,externalDocumentation:req.body.externalDiagnosis?true:false}});
    return res.status(201).json({ id, icd10Code: code, concernKind });
  } catch (e) {
    next(e);
  }
};

export const listFeeSchedule = async (req, res, next) => {
  try {
    const agencyId = parseIntValue(req.query.agencyId);
    if (!agencyId) return res.status(400).json({ error: { message: 'agencyId is required' } });
    await ClinicalEligibilityService.ensureAgencyAccess({ reqUser: req.user, agencyId });
    const schedule = await getCanonicalFeeSchedule(req.user, { agencyId, mode: 'insurance', scope: 'practice' });
    return res.json({ items: schedule.rows.map(row => ({ procedure_code: row.serviceCode, description: row.description,
      unit_price_cents: row.rateCents, unit_minutes: row.unitMinutes, source: row.source, source_label: row.sourceLabel })),
      canonical: true, revision: schedule.revision });
  } catch (e) {
    next(e);
  }
};

export const upsertFeeScheduleItem = async (req, res, next) => {
  try {
    const agencyId = parseIntValue(req.body.agencyId);
    const procedureCode = String(req.body.procedureCode || '').trim().toUpperCase();
    if (!agencyId || !procedureCode) {
      return res.status(400).json({ error: { message: 'agencyId and procedureCode are required' } });
    }
    await ClinicalEligibilityService.ensureAgencyAccess({ reqUser: req.user, agencyId });
    return res.status(409).json({ error: { code: 'CANONICAL_FEE_SCHEDULE_REQUIRED', message: 'Manage service rates in Billing → Fee schedules. Reload that schedule before saving.' }, feeSchedulePath: `/admin/medical-billing?agencyId=${agencyId}&billingSection=fee-schedules` });
  } catch (e) {
    next(e);
  }
};

export const createMedicalClaim = async (req, res, next) => {
  try {
    const agencyId = parseIntValue(req.body.agencyId);
    const clientId = parseIntValue(req.body.clientId);
    const sessionId = parseIntValue(req.body.clinicalSessionId);
    let noteId = parseIntValue(req.body.clinicalNoteId);
    if (!agencyId || !clientId || !sessionId) {
      return res.status(400).json({ error: { message: 'agencyId, clientId, and clinicalSessionId are required' } });
    }
    await ClinicalEligibilityService.ensureAgencyAccess({ reqUser: req.user, agencyId });

    const session = await ClinicalSession.findById(sessionId);
    if (!session || Number(session.agency_id) !== agencyId || Number(session.client_id) !== clientId) {
      return res.status(404).json({ error: { message: 'Session not found for this client and agency' } });
    }
    await requireTestingEligibility({agencyId,userId:Number(session.provider_user_id),serviceCodes:[session.service_code,...(Array.isArray(req.body.lines)?req.body.lines.map(line=>line.procedureCode||line.serviceCode):[]),...(Array.isArray(req.body.lineItems)?req.body.lineItems.map(line=>line.procedureCode||line.serviceCode):[])],clientId,serviceDate:session.scheduled_start_at||session.date_of_service});
    const billingAccess = await hasSchedulingBillingAccess(req.user, agencyId);
    if (!billingAccess && Number(session.provider_user_id) !== Number(req.user.id) && req[clinicalSignatureHandoff] !== true) {
      return res.status(403).json({ error: { message: 'Only the session provider or billing team can prepare this claim' } });
    }
    if (!billingAccess) {
      req.body = { agencyId, clientId, clinicalSessionId: sessionId, clinicalNoteId: noteId };
    }

    const agency = await loadAgencyFlags(agencyId);
    const flags = getMedicalBillingFlags(agency);
    const readiness = await evaluateClaimReadiness({
      agencyId,
      clientId,
      clinicalSessionId: sessionId,
      clinicalNoteId: noteId,
      requireSignedNote: !!flags.clinicalNoteSigningEnabled
    });
    if (!noteId && readiness.noteId) noteId = readiness.noteId;
    if (!noteId) return res.status(409).json({ error: { message: 'A claim must be linked to a clinical note' } });
    let approvedNote = null, approvedSession = session;

    if (noteId) {
      const [nRows] = await clinicalPool.execute(
        `SELECT * FROM clinical_notes WHERE id = ? AND clinical_session_id = ? AND agency_id = ? AND client_id = ? AND is_deleted = 0 LIMIT 1`,
        [noteId, sessionId, agencyId, clientId]
      );
      const note = nRows?.[0];
      if (!note) return res.status(404).json({ error: { message: 'Clinical note not found' } });
      const approved = await getApprovedClinicalContext({ note, session });
      approvedNote = approved.note;
      approvedSession = approved.session;
      if (flags.clinicalNoteSigningEnabled) {
        if (!note.provider_signed_at) {
          return res.status(400).json({ error: { message: 'Note must be provider-signed before creating a claim' } });
        }
        // Pending supervisor notes may enter the billing queue as drafts; submission rechecks readiness.
      }

      // One original per encounter, even after a new note version, void or deletion.
      try {
        const [existing] = await clinicalPool.execute(
          `SELECT id, claim_status, claim_lifecycle, clinical_note_id, clinical_session_id, amount_cents
           FROM clinical_claims
           WHERE agency_id = ?
             AND clinical_session_id = ?
           ORDER BY (clinical_note_id = ?) DESC, id DESC
           LIMIT 1`,
          [agencyId, sessionId, noteId]
        );
        if (existing?.[0]?.id) {
          return res.json(await schedulingResponseForUser(req.user, agencyId, {
            claim: existing[0],
            alreadyExists: true,
            diagnosisCodes: await resolveClaimDiagnosisCodes({
              agencyId,
              clientId,
              clinicalNoteId: noteId,
              approvedNote,
              diagnosisCodes: req.body.diagnosisCodes || null
            }),
            readiness
          }));
        }
      } catch (idemErr) {
        console.warn('[createMedicalClaim] idempotency check skipped', idemErr?.message || idemErr);
      }
    }

    const sourceFunding=await savedClinicalFunding(session);
    assertNoAutomaticProBonoClaim({session,noteMetadata:parseObject(approvedNote?.metadata_json),billing:sourceFunding});
    const diagnosisCodes = await resolveClaimDiagnosisCodes({
      agencyId,
      clientId,
      clinicalNoteId: noteId,
      approvedNote,
      diagnosisCodes: req.body.diagnosisCodes || null
    });
    if (!diagnosisCodes.length) {
      return res.status(400).json({
        error: {
          message:
            'Primary diagnosis is required to create a claim. Finalize intake or add a diagnosis on the chart first.',
          readiness
        }
      });
    }

    const dateOfService = await resolveClaimDateOfService({
      clinicalSessionId: sessionId,
      clinicalNoteId: noteId,
      approvedNote,
      dateOfService: req.body.dateOfService || null
    });

    let resolvedBillingNpi = req.body.billingNpi || null;
    let resolvedRenderingNpi = req.body.renderingNpi || null;
    let claimProviderMeta = null;
    let providerResolutionFailed = false;
    {
      try {
        const { resolveClaimProviders } = await import('../services/resolveClaimProviders.service.js');
        const sess = approvedSession || {};
        const renderingProviderUserId = Number(
          sess.rendering_provider_user_id || sess.provider_user_id || req.user?.id || 0
        ) || null;
        claimProviderMeta = await resolveClaimProviders({
          agencyId,
          renderingProviderUserId,
          serviceCode: sess.service_code,
          dateOfService,
          overrideMode: req.body.claimBillingMode || null
        });
        if (!resolvedBillingNpi) resolvedBillingNpi = claimProviderMeta.billingNpi || null;
        if (!resolvedRenderingNpi) resolvedRenderingNpi = claimProviderMeta.renderingNpi || null;
      } catch (resolveErr) {
        providerResolutionFailed = true;
        console.warn('[createMedicalClaim] resolveClaimProviders failed', resolveErr?.message || resolveErr);
      }
    }

    // A selected office supplies the group billing identity. Rendering/provider
    // defaults must not silently replace it with an individual's NPI.
    const { resolveClaimMdBillingProfile } = await import('../services/claimMdBillingProfile.service.js');
    const claimBillingProfile = await resolveClaimMdBillingProfile(agencyId, sessionId, { required: false, requireComplete: false });
    if (!req.body.billingNpi && claimBillingProfile) resolvedBillingNpi = claimBillingProfile.billingNpi || null;

    let lines = Array.isArray(req.body.lines) ? req.body.lines : [];
    const sessionRow = approvedSession;

    const sessionDurationMinutes = (() => {
      if (Number(sessionRow?.duration_minutes) > 0) return Number(sessionRow.duration_minutes);
      if (!sessionRow?.scheduled_start_at || !sessionRow?.scheduled_end_at) return null;
      const a = new Date(sessionRow.scheduled_start_at).getTime();
      const b = new Date(sessionRow.scheduled_end_at).getTime();
      if (!Number.isFinite(a) || !Number.isFinite(b) || b <= a) return null;
      return Math.round((b - a) / 60000);
    })();

    const approvedMetadata = parseObject(approvedNote?.metadata_json);
    const h0004 = String(approvedMetadata.serviceCode || sessionRow?.service_code || '').toUpperCase() === 'H0004';
    const h0004Quantity = h0004 ? await approvedH0004Units(agencyId, approvedMetadata) : null;
    if (h0004 && lines.length) checkH0004Lines(lines, h0004Quantity.units);
    if (!lines.length && noteId) {
      try {
        let meta = {};
        const rawMeta = approvedNote?.metadata_json;
        try {
          meta = typeof rawMeta === 'string' ? JSON.parse(rawMeta || '{}') : (rawMeta || {});
        } catch {
          meta = {};
        }
        let primary =
          String(meta.serviceCode || sessionRow?.service_code || req.body.primaryProcedureCode || '')
            .trim()
            .toUpperCase();
        let primaryUnits = Number(meta.billingPrimaryUnits || req.body.primaryUnits || 0) || 0;
        let calculatedAddons=null;
        const approvedDetails = (meta.serviceDetailAmendments || []).filter(a => a.approvedAt).at(-1)?.serviceDetails;
        const durationMins = Number(approvedDetails?.durationMinutes ?? meta.structuredChart?.durationMinutes ?? meta.durationMinutes ?? sessionDurationMinutes ?? 0) || 0;

        // Resolve units / overflow from agency medical service codes when duration is known.
        if (h0004Quantity) primaryUnits = h0004Quantity.units;
        else if (primary && durationMins > 0) {
          try {
            const AgencyMedicalServiceCode = (await import('../models/AgencyMedicalServiceCode.model.js')).default;
            const {
              ruleFromMedicalServiceCodeRow,
              resolveWithOverflowChain
            } = await import('../services/serviceCodeUnits.service.js');
            const row = await AgencyMedicalServiceCode.findByAgencyAndCode(agencyId, primary);
            if (row) {
              const primaryRule = ruleFromMedicalServiceCodeRow(row);
              const codes = await AgencyMedicalServiceCode.listByAgency(agencyId, { includeInactive: false });
              const byCode = new Map(codes.map((c) => [String(c.service_code).toUpperCase(), c]));
              const resolved = resolveWithOverflowChain(durationMins, primaryRule, (code) => {
                const hit = byCode.get(String(code).toUpperCase());
                return hit ? ruleFromMedicalServiceCodeRow(hit) : null;
              });
              if(!resolved.claimable)throw Object.assign(new Error(resolved.reason),{status:409});
              calculatedAddons=resolved.addons || null;
              if (resolved?.effectiveServiceCode) primary = resolved.effectiveServiceCode;
              if (resolved?.claimable && Number(resolved.units || 0) > 0) {
                primaryUnits = Number(resolved.units);
              }
            }
          } catch (unitErr) {
            if(unitErr.status)throw unitErr;
            console.warn('[createMedicalClaim] unit resolve skipped', unitErr?.message || unitErr);
          }
        }
        if (!primaryUnits) primaryUnits = 1;

        if (primary) {
          lines.push({
            procedureCode: primary,
            units: primaryUnits,
            chargeCents: req.body.primaryChargeCents ?? undefined,
            diagnosisPointers: '1',
            serviceDate: dateOfService
          });
        }
        const {linkedServiceRelationship}=await import('../../../frontend/src/navigation/linkedServiceBilling.js');
        const family=linkedServiceRelationship(primary);
        const addons = [...(Array.isArray(meta.billingAddons) ? meta.billingAddons : []).filter(addon=>!family || String(addon.code).toUpperCase()!==family.addon),...(calculatedAddons || [])];
        for (const a of addons) {
          const code = String(a?.code || '').trim().toUpperCase();
          if (!code || code === primary) continue;
          lines.push({
            procedureCode: code,
            units: Number(a.units || 1) || 1,
            diagnosisPointers: '1',
            serviceDate: dateOfService
          });
        }
        const modifiers = Array.isArray(meta.modifiers) ? meta.modifiers : [];
        const lineModifiers = modifiers.map(m => String(m || '').trim().toUpperCase()).filter(code => /^[A-Z0-9]{2}$/.test(code));
        if (lineModifiers.length && lines[0]) lines[0] = { ...lines[0], modifiers: [...new Set([...(lines[0].modifiers || []), ...lineModifiers])] };
      } catch (lineBuildErr) {
        if(lineBuildErr.status)throw lineBuildErr;
        console.warn('[createMedicalClaim] auto line build failed', lineBuildErr?.message || lineBuildErr);
      }
    }

    let placeOfService = req.body.placeOfService || sessionRow?.place_of_service || null;
    const insuranceSnapshot = await readClientInsurance(clientId, agencyId);
    const payerName = insuranceSnapshot?.primary?.insurerName || null;
    const afterHoursPolicy=await reconcileNewClaimAfterHours({session:sessionRow,note:approvedNote,lines,metadata:parseObject(approvedNote?.metadata_json),billing:sourceFunding});
    lines=afterHoursPolicy.lines;
    const resolvedClaimCodes = lines.map(line => line.procedureCode || line.serviceCode);
    await assertConfiguredTestingReferenceCodes({agencyId,serviceCodes:resolvedClaimCodes});
    await requireTestingEligibility({agencyId,userId:Number(sessionRow?.provider_user_id||session.provider_user_id),serviceCodes:resolvedClaimCodes,clientId,serviceDate:sessionRow?.scheduled_start_at||dateOfService});
    if (providerResolutionFailed && lines.some(line => line.chargeCents == null || line.chargeCents === '')) throw Object.assign(new Error('Resolve the claim billing provider before applying its fee schedule.'), { status: 409 });
    lines = await priceNewClaimLines({ lines, agencyId, payerId: insuranceSnapshot?.primary?.payerId || null,
      providerUserId: claimProviderMeta?.billingUserId || claimProviderMeta?.renderingUserId || sessionRow?.rendering_provider_user_id || sessionRow?.provider_user_id || null,
      dateOfService, durationMinutes: sessionDurationMinutes });

    // Seed line modifiers from office POS template (e.g. GT for Telehealth)
    try {
      const slid = Number(approvedSession?.service_location_id || 0);
      if (slid && lines.length) {
        const loc = await AgencyServiceLocation.findById(slid);
        const mods = String(loc?.default_modifiers || '').trim();
        if (mods) {
          const parsed = mods.split(/[,\s]+/).map((m) => m.trim().toUpperCase()).filter(code => /^[A-Z0-9]{2}$/.test(code));
          if (parsed.length) {
            const current = Array.isArray(lines[0].modifiers) ? lines[0].modifiers : [];
            lines[0] = { ...lines[0], modifiers: [...new Set([...current, ...parsed])].slice(0, 4) };
          }
        }
      }
    } catch {
      // optional until migration 1406
    }

    try {
      const { applyBillingClaimOverrides } = await import('../services/applyBillingClaimOverrides.service.js');
      const overrideResult = await applyBillingClaimOverrides({
        agencyId,
        clientId,
        claimId: null,
        placeOfService,
        billingNpi: resolvedBillingNpi,
        payerName,
        payerId: insuranceSnapshot?.primary?.payerId || null,
        planType: insuranceSnapshot?.primary?.planType || null,
        dateOfService
      });
      // The stored claim keeps the visit place of service. Payer place-of-service rules apply when the claim is sent.
      if (overrideResult?.billingNpi) resolvedBillingNpi = overrideResult.billingNpi;
      const modifierOverride = (overrideResult?.applied || []).find(item => item.field === 'modifiers');
      if (modifierOverride) {
        const codes = String(modifierOverride.to || '').split(/[,\s]+/).map(code => code.trim().toUpperCase()).filter(code => /^[A-Z0-9]{2}$/.test(code));
        const only = modifierOverride.serviceCode ? String(modifierOverride.serviceCode).toUpperCase() : '';
        lines = lines.map(line => !only || String(line.procedureCode).toUpperCase() === only ? { ...line, modifiers: codes, modifierSource: 'override' } : line);
      }
    } catch (ovErr) {
      // Table may not exist until migration 1399 runs.
      if (!String(ovErr?.message || '').includes('billing_claim_overrides')) {
        console.warn('[createMedicalClaim] override apply skipped', ovErr?.message || ovErr);
      }
    }

    const clinicalBlockers = approvedVersionBillingBlockers({ note: approvedNote, claim: { date_of_service: dateOfService, place_of_service: placeOfService, diagnosis_codes_json: diagnosisCodes }, lines: lines.map(line => ({ procedure_code: line.procedureCode, units: line.units })), session: approvedSession, diagnosisCodes,afterHoursDecision:afterHoursPolicy.decision });
    if (approvedNote?.clinical_version_id && lines.some(line => line.serviceDate && String(line.serviceDate).slice(0, 10) !== dateOfService)) clinicalBlockers.push('Claim line dates must match the approved clinical version.');
    if (clinicalBlockers.length) return res.status(409).json({ error: { message: 'Claim services must match the latest approved clinical version.' }, blockers: clinicalBlockers });
    const clinicalVersion = clinicalVersionReference(approvedNote);
    const amountCents = lines.reduce((s, l) => s + Number(l.chargeCents || 0), 0);
    let claim;
    // Clinical checks alone do not establish insurance, intake documentation,
    // payer enrollment or submission readiness. Full review runs before upload.
    await assertClinicalBillingApproval({ noteId, agencyId }, clinicalPool);
    if (isNonBillableDocument(approvedNote)) throw Object.assign(new Error('This clinical document is not billable.'), {status:409});
    const claimLifecycle = 'ready';
    const draftDb = await clinicalPool.getConnection();
    try {
      await draftDb.beginTransaction();
      await draftDb.execute('SELECT id FROM clinical_sessions WHERE id = ? AND agency_id = ? FOR UPDATE', [sessionId, agencyId]);
      const [[lockedNote]] = await draftDb.execute('SELECT * FROM clinical_notes WHERE id=? AND agency_id=? FOR UPDATE', [noteId, agencyId]);
      if (!lockedNote) throw Object.assign(new Error('The clinical note is unavailable.'), { status: 409 });
      await assertClinicalBillingApproval({ noteId, agencyId }, draftDb);
      const lockedContext = await getApprovedClinicalContext({ note: lockedNote, session: approvedSession }, draftDb);
      if (clinicalVersion.revisionId !== Number(lockedContext.note.clinical_version_id) || clinicalVersion.contentHash !== lockedContext.note.clinical_version_content_hash) throw Object.assign(new Error('The approved clinical version changed. Prepare the claim again.'), { status: 409 });
      const [duplicates] = await draftDb.execute(`SELECT id FROM clinical_claims WHERE agency_id = ? AND clinical_session_id = ?`, [agencyId, sessionId]);
      if (duplicates.length) {
        await draftDb.rollback();
        return res.json(billingAccess ? { claim: duplicates[0], alreadyExists: true } : { documentationQueued: true });
      }
      claim = await ClinicalClaim.create({
      clinicalSessionId: sessionId,
      agencyId,
      clientId,
      claimNumber: req.body.claimNumber || null,
      claimStatus: 'PENDING',
      amountCents,
      currencyCode: 'USD',
      claimPayload: JSON.stringify({
        source: 'medical_billing',
        lines,
        diagnosisCodes,
        claimBillingMode: claimProviderMeta?.mode || null
      }),
      metadataJson: {
        createdVia: 'medicalBilling.createMedicalClaim',
        feeScheduleSnapshot: lines.map(line => ({ serviceCode: line.procedureCode, units: line.units, chargeCents: line.chargeCents, modifiers: line.modifiers || [], modifierSource: line.modifierSource || null, ...line.feeSource })),
        claimBillingMode: claimProviderMeta?.mode || null,
        clinicalVersion,
        scheduleDerived99051:afterHoursPolicy.policyBinding,
        billingUserId: claimProviderMeta?.billingUserId || null,
        renderingUserId: claimProviderMeta?.renderingUserId || null,
        readiness: {
          ready: readiness.ready,
          blockers: readiness.blockers,
          warnings: readiness.warnings,
          planId: readiness.planId
        }
      },
      createdByUserId: req.user.id, db: draftDb
    });

    // Claim header and service lines must commit together.
      await draftDb.execute(
        `UPDATE clinical_claims SET
           clinical_note_id = ?,
           payer_name = ?,
           destination_payer_id = ?,
           member_id = NULL,
           insurance_payload = ?,
           billing_npi = ?,
           rendering_npi = ?,
           taxonomy_code = ?,
           place_of_service = ?,
           date_of_service = ?,
           claim_lifecycle = ?,
           diagnosis_codes_json = ?
         WHERE id = ?`,
        [
          noteId,
          payerName,
          insuranceSnapshot?.primary?.payerId || null,
          insuranceSnapshot ? encryptFamilyBilling(insuranceSnapshot, `claim-insurance:${agencyId}:${claim.id}`) : null,
          resolvedBillingNpi,
          resolvedRenderingNpi,
          req.body.taxonomyCode || null,
          placeOfService,
          dateOfService,
          claimLifecycle,
          JSON.stringify(diagnosisCodes),
          claim.id
        ]
      );
      let lineNum = 1;
      for (const l of lines) {
        await draftDb.execute(
          `INSERT INTO clinical_claim_lines
           (clinical_claim_id, line_number, procedure_code, modifiers_json, units, charge_cents, diagnosis_pointers, clinical_note_id, service_date)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            claim.id,
            lineNum++,
            String(l.procedureCode || '').toUpperCase(),
            l.modifiers ? JSON.stringify(l.modifiers) : null,
            Number(l.units || 1),
            Number(l.chargeCents || 0),
            l.diagnosisPointers || '1',
            noteId,
            l.serviceDate || dateOfService || null
          ]
        );
      }
      await draftDb.commit();
    } catch (error) {
      await draftDb.rollback();
      throw error;
    } finally { draftDb.release(); }

    return res.status(201).json(await schedulingResponseForUser(req.user, agencyId, {
      claim: { ...claim, claim_lifecycle: claimLifecycle, date_of_service: dateOfService, clinical_note_id: noteId },
      diagnosisCodes,
      clinicalVersion,
      readiness
    }));
  } catch (e) {
    next(e);
  }
};

export const getSessionClaimReadiness = async (req, res, next) => {
  try {
    const agencyId = parseIntValue(req.query.agencyId);
    const clientId = parseIntValue(req.query.clientId);
    const sessionId = parseIntValue(req.params.sessionId);
    const noteId = parseIntValue(req.query.clinicalNoteId);
    if (!agencyId || !clientId || !sessionId) {
      return res.status(400).json({ error: { message: 'agencyId, clientId, and sessionId are required' } });
    }
    await ClinicalEligibilityService.ensureAgencyAccess({ reqUser: req.user, agencyId });
    const agency = await loadAgencyFlags(agencyId);
    const flags = getMedicalBillingFlags(agency);
    const readiness = await evaluateClaimReadiness({
      agencyId,
      clientId,
      clinicalSessionId: sessionId,
      clinicalNoteId: noteId,
      requireSignedNote: !!flags.clinicalNoteSigningEnabled
    });
    return res.json({ readiness });
  } catch (e) {
    next(e);
  }
};

export const listMedicalClaims = async (req, res, next) => {
  try {
    const agencyId = parseIntValue(req.query.agencyId);
    if (!agencyId) return res.status(400).json({ error: { message: 'agencyId is required' } });
    await ClinicalEligibilityService.ensureAgencyAccess({ reqUser: req.user, agencyId });
    const clientId = req.query.view !== 'chart' || req.query.clientId == null ? null : Number(req.query.clientId);
    if (req.query.view === 'chart' && (!Number.isSafeInteger(clientId) || clientId < 1)) return res.status(400).json({error:{message:'A valid client ID is required.'}});
    const [rows] = await clinicalPool.execute(
      `SELECT id,id AS claimId,agency_id,payer_sequence,parent_claim_id,metadata_json, clinical_session_id, client_id, claim_number, claim_status, amount_cents, currency_code,
              clinical_note_id, payer_name, claim_lifecycle, claimmd_claim_id, claimmd_last_status,
              date_of_service, diagnosis_codes_json, place_of_service, created_at, updated_at
       FROM clinical_claims
       WHERE agency_id = ? AND is_deleted = 0 ${clientId ? 'AND client_id = ?' : ''}
       ORDER BY created_at DESC`,
      clientId ? [agencyId, clientId] : [agencyId]
    );
    await attachClaimReferences(rows,clinicalPool);
    if (clientId && req.query.view === 'chart') {
      const visits = await visitsWithoutClaim(agencyId,clientId,pool,clinicalPool);
      const latest = collapseClaimAttempts(await visibleClinicalWork(rows, {db:pool})).sort((a,b) => Number(b.id) - Number(a.id));
      return res.set('Cache-Control','no-store').json({visitsWithoutClaim:visits,claims:latest.map(row => ({
        id:row.id, dateOfService:row.date_of_service, status:row.claim_lifecycle || row.claim_status || null,
        number:row.claim_reference || row.claim_number || null, payerSequence:row.payer_sequence || 1
      }))});
    }
    const [responsibilities]=await pool.execute("SELECT r.source_key,r.id,r.amount_cents,r.status,COALESCE(SUM(a.paid_cents),0) AS paid_cents FROM family_receivables r LEFT JOIN family_receivable_allocations a ON a.receivable_id=r.id WHERE r.agency_id=? AND r.source_type='claim_responsibility' GROUP BY r.id",[agencyId]);
    const byClaim=new Map(responsibilities.map(r=>[String(r.source_key),r]));
    const claims=collapseClaimAttempts(await visibleClinicalWork(rows, { db: pool })).sort((a,b)=>Number(b.id)-Number(a.id)).slice(0,200);
    return res.json({ claims: claims.map(claim=>{const {metadata_json,...visible}=claim;return {...visible,familyResponsibility:byClaim.get(String(claim.id))||null,familyResponsibilities:claim.attempt_ids.map((id,index)=>{const balance=byClaim.get(String(id));return balance?{...balance,attemptNumber:index+1}:null;}).filter(Boolean)};}) });
  } catch (e) {
    next(e);
  }
};

export const listBillingClaimOverrideAudit = async (req, res, next) => {
  try {
    const agencyId = parseIntValue(req.query.agencyId);
    if (!agencyId) return res.status(400).json({ error: { message: 'agencyId is required' } });
    await ClinicalEligibilityService.ensureAgencyAccess({ reqUser: req.user, agencyId });
    const { listBillingClaimOverrideAudit: listAudit } = await import('../services/applyBillingClaimOverrides.service.js');
    return res.json({ items: await listAudit(agencyId, parseIntValue(req.query.overrideId)) });
  } catch (e) {
    next(e);
  }
};

const ADJUSTMENT_DESCRIPTIONS = {
  '4': 'The procedure code is inconsistent with the modifier, or a modifier is missing.',
  '45': 'The charge is above the fee schedule or contracted amount.',
  '16': 'The claim or service line is missing information needed for adjudication.',
  '96': 'This service is not a covered benefit for this payer.',
  '97': 'This service is included in another service on the claim.',
  '18': 'This is a duplicate claim or service.'
};

export const listClaimAdjustments = async (req, res, next) => {
  try {
    const agencyId = parseIntValue(req.query.agencyId);
    const claimId = parseIntValue(req.params.claimId);
    if (!agencyId || !claimId) return res.status(400).json({ error: { message: 'agencyId and claimId are required' } });
    await ClinicalEligibilityService.ensureAgencyAccess({ reqUser: req.user, agencyId });
    const [rows] = await clinicalPool.execute(`SELECT line_number, procedure_code, group_code, reason_code, amount_cents, allowed_cents, remark_codes_json, created_at
      FROM claimmd_remittance_adjustments WHERE agency_id = ? AND clinical_claim_id = ? ORDER BY line_number, id`, [agencyId, claimId]);
    return res.json({ items: (rows || []).map(row => ({ ...row, description: ADJUSTMENT_DESCRIPTIONS[String(row.reason_code)] || `Adjustment ${row.group_code}-${row.reason_code}` })) });
  } catch (e) {
    if (e?.code === 'ER_NO_SUCH_TABLE') return res.json({ items: [] });
    next(e);
  }
};

export const listBillingSuggestions = async (req, res, next) => {
  try {
    const agencyId = parseIntValue(req.query.agencyId);
    if (!agencyId) return res.status(400).json({ error: { message: 'agencyId is required' } });
    await ClinicalEligibilityService.ensureAgencyAccess({ reqUser: req.user, agencyId });
    const { listBillingSuggestions: list } = await import('../services/billingOutcomeLearning.service.js');
    return res.json({ items: await list(agencyId) });
  } catch (e) {
    if (e?.code === 'ER_NO_SUCH_TABLE') return res.json({ items: [] });
    next(e);
  }
};

export const decideBillingSuggestion = async (req, res, next) => {
  try {
    const agencyId = parseIntValue(req.body.agencyId);
    if (!agencyId) return res.status(400).json({ error: { message: 'agencyId is required' } });
    await ClinicalEligibilityService.ensureAgencyAccess({ reqUser: req.user, agencyId });
    const { decideBillingSuggestion: decide } = await import('../services/billingOutcomeLearning.service.js');
    return res.json(await decide({ agencyId, suggestionId: parseIntValue(req.params.suggestionId), decision: req.body.decision, actorUserId: req.user.id, modifier: req.body.modifier, planType: req.body.planType, effectiveFrom: req.body.effectiveFrom, effectiveThrough: req.body.effectiveThrough, policyReference: req.body.policyReference, reason: req.body.reason }));
  } catch (e) {
    if (e?.status) return res.status(e.status).json({ error: { message: e.message } });
    next(e);
  }
};

export const listBillingClaimOverrides = async (req, res, next) => {
  try {
    const agencyId = parseIntValue(req.query.agencyId);
    if (!agencyId) return res.status(400).json({ error: { message: 'agencyId is required' } });
    await ClinicalEligibilityService.ensureAgencyAccess({ reqUser: req.user, agencyId });
    const { listBillingClaimOverrides: listRows } = await import(
      '../services/applyBillingClaimOverrides.service.js'
    );
    const items = await listRows(agencyId);
    return res.json({ items });
  } catch (e) {
    next(e);
  }
};

export const upsertBillingClaimOverride = async (req, res, next) => {
  try {
    const agencyId = parseIntValue(req.body.agencyId);
    if (!agencyId) return res.status(400).json({ error: { message: 'agencyId is required' } });
    await ClinicalEligibilityService.ensureAgencyAccess({ reqUser: req.user, agencyId });
    const { upsertBillingClaimOverride: upsert } = await import(
      '../services/applyBillingClaimOverrides.service.js'
    );
    const row = await upsert({
      ...req.body,
      agencyId,
      createdByUserId: req.user.id,
      updatedByUserId: req.user.id
    });
    return res.json({ item: row });
  } catch (e) {
    if (e?.status) return res.status(e.status).json({ error: { message: e.message } });
    next(e);
  }
};

export const saveClaimMdCredentials = async (req, res, next) => {
  try {
    const agencyId = parseIntValue(req.body.agencyId);
    const accountKey = String(req.body.accountKey || '').trim();
    if (!agencyId || !accountKey) {
      return res.status(400).json({ error: { message: 'agencyId and accountKey are required' } });
    }
    await ClinicalEligibilityService.ensureAgencyAccess({ reqUser: req.user, agencyId });
    if (!isChatEncryptionConfigured()) {
      return res.status(500).json({ error: { message: 'Encryption key not configured; cannot store Claim.MD AccountKey' } });
    }
    const { ciphertextB64, ivB64, authTagB64, keyId } = encryptChatText(accountKey);
    const envelope = JSON.stringify({
      _enc: true,
      keyId,
      iv: ivB64,
      tag: authTagB64,
      ciphertext: ciphertextB64
    });
    await AgencyClaimMdCredentials.upsert({
      agencyId,
      accountId: req.body.accountId ? String(req.body.accountId) : null,
      accountKeyEnc: envelope,
      actorUserId: req.user.id
    });
    return res.json({ ok: true, meta: await AgencyClaimMdCredentials.publicMeta(agencyId) });
  } catch (e) {
    next(e);
  }
};

async function resolveClaimMdAccountKey(agencyId) {
  return (await resolveClaimMdConnection(agencyId)).accountKey;
}

export const submitClaimToClaimMd = async (req, res, next) => {
  try {
    const agencyId = parseIntValue(req.body.agencyId);
    const claimId = parseIntValue(req.params.claimId);
    if (!agencyId || !claimId || req.body.approved !== true || !/^[a-f0-9]{64}$/.test(req.body.reviewHash || '')) {
      return res.status(400).json({ error: { message: 'Review and explicitly approve this claim before submitting' } });
    }
    await ClinicalEligibilityService.ensureAgencyAccess({ reqUser: req.user, agencyId });
    if (await isSyntheticClearinghouseAgency(agencyId)) {
      const { claim, readiness, insurance, payload, reviewHash, supervision, documentation } = await prepareClaimReview(agencyId, claimId);
      const clinicalVersion = clinicalVersionReference(documentation?.note);
      if (!['ready', 'draft', 'rejected'].includes(claim.claim_lifecycle)) return res.status(409).json({ error: { message: 'This claim is already submitted, in progress, or needs reconciliation' } });
      if (!readiness.ready) return res.status(409).json({ error: { message: 'Clinical documentation is not ready for submission' }, readiness });
      if (reviewHash !== req.body.reviewHash) return res.status(409).json({ error: { message: 'Claim data changed since review. Review the updated claim before submitting.' } });
      const attemptId = crypto.randomUUID();
      const connectionId = `practice:${agencyId}`;
      const db = await clinicalPool.getConnection();
      try {
        await db.beginTransaction();
        await db.execute('SELECT id FROM clinical_sessions WHERE id=? AND agency_id=? FOR UPDATE', [claim.clinical_session_id, agencyId]);
        await assertNoSelfPayBalance(agencyId, claim.clinical_session_id);
        await db.execute('SELECT id FROM clinical_claims WHERE id = ? AND agency_id = ? FOR UPDATE', [claimId, agencyId]);
        await db.execute('SELECT id FROM clinical_notes WHERE id = ? AND agency_id = ? FOR UPDATE', [claim.clinical_note_id || null, agencyId]);
        await db.execute('SELECT id FROM clinical_note_addenda WHERE clinical_note_id = ? AND agency_id = ? FOR UPDATE', [claim.clinical_note_id || null, agencyId]);
        const latestReview = await prepareClaimReview(agencyId, claimId);
        if (!latestReview.readiness.ready || latestReview.reviewHash !== reviewHash) throw Object.assign(new Error('Documentation or billing policy changed. Review this claim again.'), { status: 409 });
        await assertClinicalVersionSubmission({ noteId: claim.clinical_note_id, agencyId, expectedRevisionId: clinicalVersion.revisionId, expectedContentHash: clinicalVersion.contentHash }, db);
        await assertOriginalTransmissionAllowed({ ...latestReview.claim, agency_id: agencyId }, db);
        const practiceClaimId = `practice-${claimId}`;
        const [queued] = await db.execute(`UPDATE clinical_claims SET claim_lifecycle = 'submitted', claim_status = 'SUBMITTED', member_id = NULL,
          insurance_payload = ?, claimmd_connection_id = ?, billing_npi = ?, rendering_npi = ?, destination_payer_id = ?,
          claimmd_last_status = 'PRACTICE', claimmd_submitted_at = NOW(), claimmd_claim_id = ?, claim_number = ?
          WHERE id = ? AND agency_id = ? AND is_deleted = 0
          AND claim_lifecycle IN ('ready','draft','rejected') AND billing_revision = ?`,
          [encryptFamilyBilling(insurance, `claim-insurance:${agencyId}:${claimId}`), connectionId, payload.bill_npi || null, payload.prov_npi || null, payload.payerid || null, practiceClaimId, payload.pcn, claimId, agencyId, claim.billing_revision]);
        if (!queued.affectedRows) throw Object.assign(new Error('This claim changed or is already being submitted. Refresh its review.'), { status: 409 });
        await recordClaimEvent({ agencyId, claimId, connectionId, eventKey: `practice:${attemptId}`, eventType: 'approved_submission', status: 'PRACTICE', actorUserId: req.user.id, payload: { reviewHash, clinicalVersion, mode: 'practice', practice: true, payload, supervision, appliedOverrides: latestReview.appliedOverrides || [] } }, db);
        await recordClaimEvent({ agencyId, claimId, connectionId, eventKey: `practice-ack:${attemptId}`, eventType: 'acknowledgement', status: 'PRACTICE', actorUserId: req.user.id, payload: { messages: [{ message: 'Practice acknowledgement. This claim was not sent to Claim.MD or a payer.', status: 'PRACTICE' }], claimMdId: practiceClaimId } }, db);
        await db.commit();
      } catch (e) { await db.rollback(); throw e; } finally { db.release(); }
      return res.json({ ok: true, accepted: true, practice: true, message: 'Practice submission recorded in this app. Nothing was sent to Claim.MD or a payer.' });
    }
    await assertLiveClearinghouseAgency(agencyId);
    const connection = await resolveClaimMdConnection(agencyId);
    requireClaimMdTransmission(connection);
    if (req.body.accountMode !== connection.mode) return res.status(409).json({ error: { message: 'The connection mode changed. Review the account mode again.' } });
    const { claim, readiness, insurance, payload, reviewHash, supervision, documentation } = await prepareClaimReview(agencyId, claimId);
    const clinicalVersion = clinicalVersionReference(documentation?.note);
    if (!['ready', 'draft', 'rejected'].includes(claim.claim_lifecycle)) return res.status(409).json({ error: { message: 'This claim is already submitted, in progress, or needs reconciliation' } });
    if (claim.claimmd_connection_id && claim.claimmd_connection_id !== connection.connectionId) return res.status(409).json({ error: { message: 'Reconcile the claim in its original Claim.MD account before changing accounts' } });
    if (!readiness.ready) return res.status(409).json({ error: { message: 'Clinical documentation is not ready for submission' }, readiness });
    if (reviewHash !== req.body.reviewHash) return res.status(409).json({ error: { message: 'Claim data changed since review. Review the updated claim before submitting.' } });
    const attemptId = crypto.randomUUID();
    const feeUsageId=await reserveMedicalServiceUsage({agencyId,kind:'claim',sourceId:Number(claimId)});
    const db = await clinicalPool.getConnection();
    try {
      await db.beginTransaction();
      await db.execute('SELECT id FROM clinical_sessions WHERE id=? AND agency_id=? FOR UPDATE',[claim.clinical_session_id,agencyId]);
      await assertNoSelfPayBalance(agencyId,claim.clinical_session_id);
      await db.execute('SELECT id FROM clinical_claims WHERE id = ? AND agency_id = ? FOR UPDATE',[claimId,agencyId]);
      await db.execute('SELECT id FROM clinical_notes WHERE id = ? AND agency_id = ? FOR UPDATE',[claim.clinical_note_id || null,agencyId]);
      await db.execute('SELECT id FROM clinical_note_addenda WHERE clinical_note_id = ? AND agency_id = ? FOR UPDATE',[claim.clinical_note_id || null,agencyId]);
      const latestReview = await prepareClaimReview(agencyId,claimId);
      if (!latestReview.readiness.ready || latestReview.reviewHash !== reviewHash) throw Object.assign(new Error('Documentation or billing policy changed. Review this claim again.'),{status:409});
      await assertClinicalVersionSubmission({ noteId: claim.clinical_note_id, agencyId, expectedRevisionId: clinicalVersion.revisionId, expectedContentHash: clinicalVersion.contentHash }, db);
      await assertOriginalTransmissionAllowed({...latestReview.claim,agency_id:agencyId},db);
      await assertAssistantBillingCommand(req);
      const [queued] = await db.execute(`UPDATE clinical_claims SET claim_lifecycle = 'queued', member_id = NULL,
        insurance_payload = ?, claimmd_connection_id = ?, billing_npi = ?, rendering_npi = ?, destination_payer_id = ?, claim_number = ? WHERE id = ? AND agency_id = ? AND is_deleted = 0
        AND claim_lifecycle IN ('ready','draft','rejected') AND billing_revision = ?`,
        [encryptFamilyBilling(insurance, `claim-insurance:${agencyId}:${claimId}`), connection.connectionId, payload.bill_npi || null, payload.prov_npi || null, payload.payerid || null, payload.pcn, claimId, agencyId, claim.billing_revision]);
      if (!queued.affectedRows) throw Object.assign(new Error('This claim changed or is already being submitted. Refresh its review.'), { status: 409 });
      await recordClaimEvent({ agencyId, claimId, connectionId: connection.connectionId, eventKey: `submission:${attemptId}`,
        eventType: 'approved_submission', actorUserId: req.user.id, payload: { reviewHash, clinicalVersion, mode: connection.mode, payload,
          ...(assistantBillingAuthorization(req)?{authorization:assistantBillingAuthorization(req)}:{}),
          supervision, appliedOverrides: latestReview.appliedOverrides || [] } }, db);
      await db.commit();
    } catch (e) { await db.rollback(); throw e; } finally { db.release(); }
    // A transport failure stays queued: never automatically repeat a possibly successful upload.
    const result = await uploadClaims({ agencyId, accountKey: connection.accountKey, fileContents: JSON.stringify({ claim: [payload] }), filename: `claim-${claimId}.json` });
    const ack = asList(result.claim).find(row => String(row.remote_claimid || '') === String(payload.remote_claimid));
    if (!ack?.claimmd_id && !ack?.claimid) throw Object.assign(new Error('Claim.MD did not acknowledge this claim. Reconcile its status before retrying.'), { status: 502 });
    const accepted = ack.status === 'A';
    const lifecycle = accepted ? 'submitted' : ack.status === 'R' ? 'rejected' : 'queued';
    const ackDb = await clinicalPool.getConnection();
    try {
      await ackDb.beginTransaction();
      await recordClaimEvent({ agencyId, claimId, connectionId: connection.connectionId, eventKey: `ack:${attemptId}`,
        eventType: 'acknowledgement', status: ack.status || null, payload: { messages: asList(ack.messages), claimMdId: String(ack.claimmd_id || ack.claimid) } }, ackDb);
      await ackDb.execute(`UPDATE clinical_claims SET claim_lifecycle = ?, claim_status = ?, claimmd_last_status = ?,
        claimmd_submitted_at = NOW(), claimmd_claim_id = ? WHERE id = ? AND agency_id = ? AND claim_lifecycle = 'queued'`,
        [lifecycle, accepted ? 'SUBMITTED' : 'PENDING', String(ack.status || 'unknown'), String(ack.claimmd_id || ack.claimid), claimId, agencyId]);
      await ackDb.commit();
    } catch (e) { await ackDb.rollback(); throw e; } finally { ackDb.release(); }
    await completeMedicalServiceUsage(feeUsageId,agencyId);
    return res.json({ ok: true, accepted, message: accepted
      ? 'Acknowledged by Claim.MD. Payer transmission may still require approval in the Claim.MD portal.'
      : 'Claim.MD returned an issue. Review the claim history before taking further action.' });
  } catch (e) { next(e); }
};

export const refreshClaimMdResponses = async (req, res, next) => {
  try {
    const agencyId = parseIntValue(req.query.agencyId || req.body.agencyId);
    if (!agencyId) return res.status(400).json({ error: { message: 'agencyId is required' } });
    await ClinicalEligibilityService.ensureAgencyAccess({ reqUser: req.user, agencyId });
    const connection = await resolveClaimMdConnection(agencyId);
    return res.json(await syncClaimMdResponses({ agencyId, connection }));
  } catch (e) { next(e); }
};

export const listClaimMdEras = async (req, res, next) => {
  try {
    const agencyId = parseIntValue(req.query.agencyId);
    if (!agencyId) return res.status(400).json({ error: { message: 'agencyId is required' } });
    await ClinicalEligibilityService.ensureAgencyAccess({ reqUser: req.user, agencyId });
    const accountKey = await resolveClaimMdAccountKey(agencyId);
    const practice = await Agency.findById(agencyId);
    const taxId = String(practice.tax_id || '').replace(/\D/g, '');
    if (taxId.length !== 9) return res.status(409).json({ error: { message: 'Configure the agency tax ID first' } });
    const { assertExclusiveClaimMdTaxId } = await import('../services/claimMdBillingProfile.service.js');
    await assertExclusiveClaimMdTaxId(agencyId, taxId);
    const result = await fetchEraList({ agencyId, accountKey, page: req.query.page || '1', taxId });
    const eras = asList(result.era).filter(row => taxId.length === 9 && String(row.prov_taxid || '').replace(/\D/g, '') === taxId);
    return res.json({ eras });
  } catch (e) {
    next(e);
  }
};

export const checkClaimMdEligibility = async (req, res) => {
  return res.status(410).json({ error: { message: 'Use the client insurance verification screen so eligibility evidence is scoped and saved to the client and date of service.' } });
};

/** Parse Documentation Hub panels into goals array for saveTreatmentPlanToChart. */
export function panelsToTreatmentPlanGoals(panels = []) {
  const goals = [];
  let current = null;
  for (const p of panels) {
    if (p.kind === 'goal' || /^Goal\s*\d+/i.test(p.id || p.title || '')) {
      current = {
        goalIndex: p.index || goals.length + 1,
        goalText: p.text || '',
        projectedCompletion: null,
        objectives: []
      };
      goals.push(current);
    } else if (current && (p.kind === 'objective' || /^Objective\s*\d+/i.test(p.id || p.title || ''))) {
      current.objectives.push({
        objectiveIndex: p.index || current.objectives.length + 1,
        objectiveText: p.text || ''
      });
    } else if (current && (p.kind === 'projected_time' || /^Projected/i.test(p.id || p.title || ''))) {
      current.projectedCompletion = p.text || '';
    }
  }
  return goals;
}

export const encryptPayloadForChart = maybeEncryptNotePayload;
export const decryptPayloadFromChart = maybeDecryptNotePayload;

const billingReportFiltersFromRequest = (req) => ({
  startDate: req.query.startDate || null,
  endDate: req.query.endDate || null,
  clientId: req.query.clientId || null,
  providerId: req.query.providerId || null,
  status: req.query.status || null,
  serviceCode: req.query.serviceCode || null,
  payer: req.query.payer || null,
  placeOfService: req.query.placeOfService || null,
  search: req.query.search || null
});

const numericReportSummary = (summary = {}) => Object.fromEntries(
  Object.entries(summary).map(([key, value]) => [key, Number(value || 0)])
);

const billingCsvEscape = (value) => {
  let output = value;
  if (value instanceof Date && !Number.isNaN(value.getTime())) output = value.toISOString();
  else if (value && typeof value === 'object') output = JSON.stringify(value);
  const str = output == null ? '' : String(output);
  return /[",\n\r]/.test(str) ? `"${str.replace(/"/g, '""')}"` : str;
};

/** Report definitions used by the Medical Billing report builder. */
export const listMedicalBillingReportCatalog = async (req, res, next) => {
  try {
    const agencyId = parseIntValue(req.query.agencyId);
    if (!agencyId) return res.status(400).json({ error: { message: 'agencyId is required' } });
    await ClinicalEligibilityService.ensureAgencyAccess({ reqUser: req.user, agencyId });
    return res.json({ reports: await getBillingReportCatalog() });
  } catch (e) {
    next(e);
  }
};

/** Run a filtered, read-only report over the medical billing data plane. */
export const runMedicalBillingReport = async (req, res, next) => {
  try {
    const agencyId = parseIntValue(req.query.agencyId);
    if (!agencyId) return res.status(400).json({ error: { message: 'agencyId is required' } });
    await ClinicalEligibilityService.ensureAgencyAccess({ reqUser: req.user, agencyId });
    const limit = Math.min(200, Math.max(1, Number(req.query.limit) || 50));
    const offset = Math.max(0, Number(req.query.offset) || 0);
    const result = await executeBillingReport({
      agencyId,
      type: req.query.type || 'claims',
      filters: billingReportFiltersFromRequest(req),
      limit,
      offset
    });
    return res.json({
      report: result.report,
      rows: result.rows,
      summary: numericReportSummary(result.summary),
      pagination: {
        total: result.total,
        limit: result.limit,
        offset: result.offset,
        hasNextPage: result.offset + result.rows.length < result.total
      },
      readOnly: true,
      notice: result.notice || null
    });
  } catch (e) {
    next(e);
  }
};

/** Export all filtered report rows (up to 10,000) as CSV. */
export const exportMedicalBillingReportCsv = async (req, res, next) => {
  try {
    const agencyId = parseIntValue(req.query.agencyId);
    if (!agencyId) return res.status(400).json({ error: { message: 'agencyId is required' } });
    await ClinicalEligibilityService.ensureAgencyAccess({ reqUser: req.user, agencyId });
    const result = await executeBillingReport({
      agencyId,
      type: req.query.type || 'claims',
      filters: billingReportFiltersFromRequest(req),
      limit: 10000,
      offset: 0
    });
    const columns = result.report.columns || [];
    const lines = [columns.map((column) => billingCsvEscape(column.label)).join(',')];
    for (const row of result.rows || []) {
      lines.push(columns.map((column) => billingCsvEscape(row[column.key])).join(','));
    }
    const safeType = String(result.report.type || 'report').replace(/[^a-z0-9_-]/gi, '-');
    const filename = `medical-billing-${safeType}-${new Date().toISOString().slice(0, 10)}.csv`;
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    return res.status(200).send(lines.join('\n'));
  } catch (e) {
    next(e);
  }
};

export const listMedicalServiceCodes = async (req, res, next) => {
  try {
    const agencyId = parseIntValue(req.query.agencyId);
    if (!agencyId) return res.status(400).json({ error: { message: 'agencyId is required' } });
    return res.json(await medicalServiceCatalogRead({user:req.user,agencyId,
      includeInactive:String(req.query.includeInactive||'')==='1',readOnly:String(req.query.readOnly||'')==='1',includeProBono:req.query.includeProBono==='1'}));
  } catch (e) {
    next(e);
  }
};

export const upsertMedicalServiceCode = async (req, res, next) => {
  try {
    const agencyId = parseIntValue(req.body.agencyId);
    const serviceCode = String(req.body.serviceCode || '').trim().toUpperCase();
    if (!agencyId || !serviceCode) {
      return res.status(400).json({ error: { message: 'agencyId and serviceCode are required' } });
    }
    await ClinicalEligibilityService.ensureAgencyAccess({ reqUser: req.user, agencyId });

    let ladderBandsJson = req.body.ladderBands || req.body.ladderBandsJson || null;
    const mode = String(req.body.unitCalcMode || 'SINGLE').toUpperCase();
    if (!ladderBandsJson && mode === 'MEDICAID_8_MINUTE_LADDER') {
      ladderBandsJson = buildMedicaid8MinuteBands({
        unitMinutes: req.body.unitMinutes || 15,
        maxUnits: req.body.maxUnitsPerSession || 12,
        minMinutes: req.body.minMinutes || 8
      });
    }

    const allowedCredentialTiers = Array.isArray(req.body.allowedCredentialTiers)
      ? req.body.allowedCredentialTiers
      : (typeof req.body.allowedCredentialTiers === 'string' && req.body.allowedCredentialTiers.trim()
        ? req.body.allowedCredentialTiers.split(',').map((t) => t.trim()).filter(Boolean)
        : null);

    const allowedPlaceOfService = Array.isArray(req.body.allowedPlaceOfService)
      ? req.body.allowedPlaceOfService
      : (typeof req.body.allowedPlaceOfService === 'string' && req.body.allowedPlaceOfService.trim()
        ? req.body.allowedPlaceOfService.split(',').map((t) => t.trim()).filter(Boolean)
        : null);

    const existingCode = await AgencyMedicalServiceCode.findByAgencyAndCode(agencyId, serviceCode);
    const { isClinicalAddon } = await import('../utils/clinicalServiceCodeCatalog.js');
    const isAddon = isClinicalAddon(serviceCode) || (req.body.isAddon !== undefined
      ? [true, 1, '1', 'true'].includes(req.body.isAddon)
      : !!existingCode?.isAddon);
    const isActive = medicalCatalogActiveChoice(req.body.isActive, existingCode, serviceCode);
    const item = await AgencyMedicalServiceCode.upsert({
      agencyId,
      serviceCode,
      description: req.body.description || null,
      unitCalcMode: mode,
      unitMinutes: req.body.unitMinutes ?? null,
      minMinutes: req.body.minMinutes ?? null,
      maxMinutes: req.body.maxMinutes ?? null,
      maxUnitsPerSession: req.body.maxUnitsPerSession ?? null,
      maxUnitsPerDay: req.body.maxUnitsPerDay ?? null,
      ladderBandsJson,
      overflowServiceCode: req.body.overflowServiceCode || null,
      overflowAtMinutes: req.body.overflowAtMinutes ?? null,
      defaultPlaceOfService: req.body.defaultPlaceOfService || null,
      allowedPlaceOfService,
      allowedCredentialTiers,
      isAddon,
      isActive,
      sessionMode: req.body.sessionMode || req.body.session_mode || 'either',
      createdByUserId: req.user.id
    });

    if (
      req.body.missedBillingMode !== undefined
      || req.body.missedBillingServiceCode !== undefined
      || req.body.missedBillingTriggers !== undefined
    ) {
      try {
        await AgencyMedicalServiceCode.updateMissedBillingOverride(agencyId, serviceCode, {
          missedBillingMode: req.body.missedBillingMode ?? 'none',
          missedBillingServiceCode: req.body.missedBillingServiceCode ?? null,
          missedBillingTriggers: req.body.missedBillingTriggers ?? 'no_show,late_cancel'
        });
      } catch (e) {
        if (e?.code !== 'ER_BAD_FIELD_ERROR') throw e;
      }
    }

    try {
      const {
        syncClinicalCodePresent,
        removeServiceCodeEverywhere
      } = await import('../services/agencyServiceCodeCatalog.service.js');
      if (!isActive && existingCode?.isActive) {
        await removeServiceCodeEverywhere(agencyId, serviceCode, {
          skipMedical: true,
          forceAllSurfaces: true
        });
      } else if (isActive) {
        await syncClinicalCodePresent(agencyId, serviceCode, { actorUserId: req.user.id });
      }
    } catch (cause) {
      const { catalogSynchronizationError } = await import('../services/agencyServiceCodeCatalog.service.js');
      throw catalogSynchronizationError(cause);
    }

    return res.status(201).json({ item });
  } catch (e) {
    next(e);
  }
};

export const previewServiceCodeUnits = async (req, res, next) => {
  try {
    const agencyId = parseIntValue(req.body.agencyId || req.query.agencyId);
    const serviceCode = String(req.body.serviceCode || req.query.serviceCode || '').trim().toUpperCase();
    const minutes = Number(req.body.minutes || req.query.minutes || 0);
    if (!agencyId || !serviceCode) {
      return res.status(400).json({ error: { message: 'agencyId and serviceCode are required' } });
    }
    await ClinicalEligibilityService.ensureAgencyAccess({ reqUser: req.user, agencyId });

    const row = await AgencyMedicalServiceCode.findByAgencyAndCode(agencyId, serviceCode);
    if (!row) {
      return res.status(404).json({ error: { message: `No medical service code ${serviceCode} for this agency` } });
    }
    const primary = ruleFromMedicalServiceCodeRow(row);
    const codes = await AgencyMedicalServiceCode.listByAgency(agencyId, { includeInactive: false });
    const byCode = new Map(codes.map((c) => [String(c.service_code).toUpperCase(), c]));
    const result = resolveWithOverflowChain(minutes, primary, (code) => {
      const hit = byCode.get(String(code).toUpperCase());
      return hit ? ruleFromMedicalServiceCodeRow(hit) : null;
    });
    return res.json({
      ...result,
      maxUnitsPerDay: primary.maxUnitsPerDay || null,
      maxUnitsPerSession: primary.maxUnitsPerSession || null,
      ladderBands: primary.ladderBandsJson
        || (String(primary.unitCalcMode).toUpperCase() === 'MEDICAID_8_MINUTE_LADDER'
          ? buildMedicaid8MinuteBands({
            unitMinutes: primary.unitMinutes || 15,
            maxUnits: primary.maxUnitsPerSession || 12,
            minMinutes: primary.minMinutes || 8
          })
          : null)
    });
  } catch (e) {
    next(e);
  }
};

export const listServiceLocations = async (req, res, next) => {
  try {
    const agencyId = parseIntValue(req.query.agencyId);
    if (!agencyId) return res.status(400).json({ error: { message: 'agencyId is required' } });
    await ClinicalEligibilityService.ensureAgencyAccess({ reqUser: req.user, agencyId });
    if (String(req.query.forNoteAid || '') === '1') return res.json({choices:await assignedNoteLocations(req.user.id,agencyId)});
    const items = await AgencyServiceLocation.listByAgency(agencyId, {
      includeInactive: String(req.query.includeInactive || '') === '1'
    });
    const offices = await OfficeLocation.findBillingByAgency(agencyId);
    const affiliated = await OrganizationAffiliation.listActiveOrganizationsForAgency(agencyId).catch(() => []);
    const schools = (affiliated || []).filter((org) => {
      const t = String(org.organization_type || '').toLowerCase();
      return !t || t === 'school' || t === 'program';
    }).map((org) => ({ id: org.id, name: org.name || `School #${org.id}` }));
    let groupNpis = [];
    try {
      const [npiRows] = await pool.execute(
        `SELECT id, npi_number, label, taxonomy_code, office_location_id, notes, is_active
         FROM agency_group_npis
         WHERE agency_id = ? AND is_active = 1
         ORDER BY office_location_id, id`,
        [agencyId]
      );
      groupNpis = npiRows || [];
    } catch {
      groupNpis = [];
    }
    return res.json({ items, billingOffices: offices || [], schools, groupNpis });
  } catch (e) {
    next(e);
  }
};

export const createServiceLocation = async (req, res, next) => {
  try {
    const agencyId = parseIntValue(req.body.agencyId);
    const name = String(req.body.name || '').trim();
    const placeOfService = String(req.body.placeOfService || '').trim();
    if (!agencyId || !name || !placeOfService) {
      return res.status(400).json({ error: { message: 'agencyId, name, and placeOfService are required' } });
    }
    await ClinicalEligibilityService.ensureAgencyAccess({ reqUser: req.user, agencyId });
    const item = await AgencyServiceLocation.create({
      agencyId,
      name,
      placeOfService,
      streetAddress: req.body.streetAddress || null,
      city: req.body.city || null,
      state: req.body.state || null,
      postalCode: req.body.postalCode || null,
      notes: req.body.notes || null,
      requiresCredentialing: !!req.body.requiresCredentialing,
      billingOfficeLocationId: parseIntValue(req.body.billingOfficeLocationId),
      schoolOrganizationId: parseIntValue(req.body.schoolOrganizationId),
      createdByUserId: req.user.id
    });
    return res.status(201).json({ item });
  } catch (e) {
    next(e);
  }
};

/**
 * Find-or-create a POS 03 school service location for booking.
 * Claims still bill under the tenant billing office; school is the clinical site only.
 */
export const ensureSchoolServiceLocation = async (req, res, next) => {
  try {
    const agencyId = parseIntValue(req.body.agencyId);
    const schoolOrganizationId = parseIntValue(req.body.schoolOrganizationId);
    if (!agencyId || !schoolOrganizationId) {
      return res.status(400).json({ error: { message: 'agencyId and schoolOrganizationId are required' } });
    }
    await ClinicalEligibilityService.ensureAgencyAccess({ reqUser: req.user, agencyId });

    const { ensureSchoolServiceLocation } = await import('../services/officeBillingSites.service.js');
    const existing = await AgencyServiceLocation.findByAgencyAndSchool(agencyId, schoolOrganizationId);
    const item = await ensureSchoolServiceLocation({
      agencyId,
      schoolOrganizationId,
      actorUserId: req.user.id,
      billingOfficeLocationId: parseIntValue(req.body.billingOfficeLocationId)
    });
    if (!item) return res.status(404).json({ error: { message: 'School organization not found' } });
    return res.status(existing ? 200 : 201).json({ item, created: !existing });
  } catch (e) {
    next(e);
  }
};

export const updateBillingOffice = async (req, res, next) => {
  try {
    const id = parseIntValue(req.params.officeId);
    const agencyId = parseIntValue(req.body.agencyId);
    if (!id || !agencyId) return res.status(400).json({ error: { message: 'officeId and agencyId are required' } });
    await ClinicalEligibilityService.ensureAgencyAccess({ reqUser: req.user, agencyId });
    const existing = await OfficeLocation.findById(id);
    if (!existing || Number(existing.agency_id) !== agencyId) {
      return res.status(404).json({ error: { message: 'This billing office belongs to the practice that owns the building.' } });
    }
    const practiceNpi = req.body.practiceNpi === undefined ? undefined : String(req.body.practiceNpi || '').replace(/\D/g, '');
    if (practiceNpi !== undefined && practiceNpi && !/^\d{10}$/.test(practiceNpi)) {
      return res.status(400).json({ error: { message: 'The practice NPI must be 10 digits.' } });
    }
    const updates = {};
    if (req.body.name !== undefined) updates.name = String(req.body.name || '').slice(0, 255);
    if (req.body.practiceName !== undefined) updates.practice_name = String(req.body.practiceName || '').slice(0, 255);
    if (req.body.claimFacilityName !== undefined) updates.claim_facility_name = req.body.claimFacilityName;
    if (req.body.streetAddress !== undefined) updates.street_address = String(req.body.streetAddress || '').slice(0, 255);
    if (req.body.city !== undefined) updates.city = String(req.body.city || '').slice(0, 128);
    if (req.body.state !== undefined) updates.state = String(req.body.state || '').slice(0, 64);
    if (req.body.postalCode !== undefined) updates.postal_code = String(req.body.postalCode || '').slice(0, 32);
    if (req.body.phone !== undefined) updates.phone = String(req.body.phone || '').slice(0, 40);
    if (practiceNpi !== undefined) updates.practice_npi = practiceNpi || null;
    if (req.body.taxonomyCode !== undefined) updates.taxonomy_code = String(req.body.taxonomyCode || '').slice(0, 32);
    const item = await OfficeLocation.update(id, updates);
    return res.json({ item });
  } catch (e) {
    next(e);
  }
};

export const updateServiceLocation = async (req, res, next) => {
  try {
    const id = parseIntValue(req.params.locationId);
    const agencyId = parseIntValue(req.body.agencyId);
    if (!id || !agencyId) return res.status(400).json({ error: { message: 'locationId and agencyId are required' } });
    await ClinicalEligibilityService.ensureAgencyAccess({ reqUser: req.user, agencyId });
    const existing = await AgencyServiceLocation.findById(id);
    if (!existing || Number(existing.agency_id) !== agencyId) {
      return res.status(404).json({ error: { message: 'Service location not found' } });
    }
    const item = await AgencyServiceLocation.update(id, {
      name: req.body.name,
      placeOfService: req.body.placeOfService,
      streetAddress: req.body.streetAddress,
      city: req.body.city,
      state: req.body.state,
      postalCode: req.body.postalCode,
      notes: req.body.notes,
      requiresCredentialing: req.body.requiresCredentialing,
      billingOfficeLocationId: req.body.billingOfficeLocationId === null
        ? null
        : parseIntValue(req.body.billingOfficeLocationId),
      schoolOrganizationId: req.body.schoolOrganizationId === null
        ? null
        : parseIntValue(req.body.schoolOrganizationId),
      isActive: req.body.isActive
    });
    return res.json({ item });
  } catch (e) {
    next(e);
  }
};

/**
 * Apply service code + location + unit resolution onto a clinical session (encounter).
 */
export const applyEncounterBilling = async (req, res, next) => {
  try {
    const sessionId = parseIntValue(req.params.sessionId);
    const agencyId = parseIntValue(req.body.agencyId);
    const session = await ClinicalSession.findById(sessionId);
    if (!session) return res.status(404).json({ error: { message: 'Clinical session not found' } });
    const aid = agencyId || Number(session.agency_id);
    if (Number(session.agency_id) !== aid) return res.status(404).json({ error: { message: 'Clinical session not found for this agency' } });
    await ClinicalEligibilityService.ensureAgencyAccess({ reqUser: req.user, agencyId: aid });

    const serviceCode = String(req.body.serviceCode || session.service_code || '').trim().toUpperCase();
    const [[signedSource]]=await clinicalPool.execute('SELECT id FROM clinical_notes WHERE clinical_session_id=? AND agency_id=? AND provider_signed_at IS NOT NULL LIMIT 1',[sessionId,aid]);
    if(signedSource) return res.status(409).json({error:{message:'For a signed encounter, request service-code/unit changes through a signed note amendment. Use the claim billing editor for supported claim-only POS/modifier corrections.'}});
    const minutes = Number(req.body.durationMinutes ?? session.duration_minutes ?? 0);
    const serviceLocationId = parseIntValue(req.body.serviceLocationId) || session.service_location_id || null;
    let billingOfficeLocationId =
      parseIntValue(req.body.billingOfficeLocationId) || session.billing_office_location_id || null;
    let placeOfService = req.body.placeOfService || session.place_of_service || null;
    const modifiers = req.body.modifiers != null
      ? String(req.body.modifiers || '').trim()
      : (session.modifiers || null);
    const reason = String(req.body.reason || req.body.amendmentReason || '').trim() || null;

    let location = null;
    if (serviceLocationId) {
      location = await AgencyServiceLocation.findById(serviceLocationId);
      if (location && Number(location.agency_id) === aid) {
        placeOfService = placeOfService || location.place_of_service;
        billingOfficeLocationId = billingOfficeLocationId || location.billing_office_location_id || null;
      }
    }

    let resolution = null;
    if (serviceCode && minutes > 0) {
      const row = await AgencyMedicalServiceCode.findByAgencyAndCode(aid, serviceCode);
      if (row) {
        const primary = ruleFromMedicalServiceCodeRow(row);
        const codes = await AgencyMedicalServiceCode.listByAgency(aid);
        const byCode = new Map(codes.map((c) => [String(c.service_code).toUpperCase(), c]));
        resolution = resolveWithOverflowChain(minutes, primary, (code) => {
          const hit = byCode.get(String(code).toUpperCase());
          return hit ? ruleFromMedicalServiceCodeRow(hit) : null;
        });
        placeOfService = placeOfService || primary.defaultPlaceOfService || null;
      }
    }

    try {
      await clinicalPool.execute(
        `UPDATE clinical_sessions SET
           service_code = ?,
           effective_service_code = ?,
           service_location_id = ?,
           billing_office_location_id = ?,
           place_of_service = ?,
           duration_minutes = ?,
           billed_units = ?,
           claim_blocked_reason = CASE WHEN claim_blocked_reason LIKE 'SELF_PAY_ONLY:%'
             OR encounter_status IN ('no_show', 'cancelled', 'canceled', 'voided', 'rescheduled')
             THEN claim_blocked_reason ELSE ? END,
           updated_at = CURRENT_TIMESTAMP
         WHERE id = ?`,
        [
          serviceCode || null,
          resolution?.effectiveServiceCode || serviceCode || null,
          serviceLocationId,
          billingOfficeLocationId,
          placeOfService || null,
          minutes || null,
          resolution?.claimable ? resolution.units : null,
          resolution && !resolution.claimable ? resolution.reason : null,
          sessionId
        ]
      );
    } catch (schemaErr) {
      return res.status(500).json({
        error: {
          message: 'Clinical session billing columns missing. Run clinical migration 003_session_service_code_location.sql',
          details: schemaErr?.message
        }
      });
    }

    const diffs = [];
    const track = (fieldKey, fromValue, toValue) => {
      const from = fromValue == null ? '' : String(fromValue);
      const to = toValue == null ? '' : String(toValue);
      if (from === to) return;
      diffs.push({ fieldKey, fromValue: from || null, toValue: to || null });
    };
    track('service_code', session.service_code, serviceCode);
    track('service_location_id', session.service_location_id, serviceLocationId);
    track('place_of_service', session.place_of_service, placeOfService);
    track('billing_office_location_id', session.billing_office_location_id, billingOfficeLocationId);
    track('duration_minutes', session.duration_minutes, minutes);

    let linkedNoteId = parseIntValue(req.body.clinicalNoteId) || null;
    if (!linkedNoteId) {
      try {
        const [nRows] = await clinicalPool.execute(
          `SELECT id FROM clinical_notes
           WHERE clinical_session_id = ? AND is_deleted = 0
           ORDER BY provider_signed_at IS NULL, id DESC
           LIMIT 1`,
          [sessionId]
        );
        linkedNoteId = nRows?.[0]?.id || null;
      } catch {
        linkedNoteId = null;
      }
    }

    for (const d of diffs) {
      await insertBillingAmendment({
        sessionId,
        noteId: linkedNoteId,
        agencyId: aid,
        userId: req.user.id,
        fieldKey: d.fieldKey,
        fromValue: d.fromValue,
        toValue: d.toValue,
        reason
      });
    }

    if (diffs.length) {
      ActivityLogService.logActivity({
        userId: req.user.id,
        agencyId: aid,
        actionType: 'clinical_note_billing_amended',
        metadata: {
          sessionId,
          noteId: linkedNoteId,
          changes: diffs,
          reason
        }
      }, req);
      if (linkedNoteId) {
        try {
          const [noteRows] = await clinicalPool.execute(
            `SELECT metadata_json FROM clinical_notes WHERE id = ? LIMIT 1`,
            [linkedNoteId]
          );
          let noteMeta = {};
          try {
            const raw = noteRows?.[0]?.metadata_json;
            noteMeta = typeof raw === 'string' ? JSON.parse(raw || '{}') : (raw || {});
          } catch {
            noteMeta = {};
          }
          noteMeta.billingAmendments = [
            ...(Array.isArray(noteMeta.billingAmendments) ? noteMeta.billingAmendments : []),
            {
              at: new Date().toISOString(),
              byUserId: req.user.id,
              reason,
              changes: diffs
            }
          ];
          await clinicalPool.execute(
            `UPDATE clinical_notes SET metadata_json = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
            [JSON.stringify(noteMeta), linkedNoteId]
          );
        } catch {
          // metadata is best-effort
        }
      }
    }

    const updated = await ClinicalSession.findById(sessionId);
    return res.json({
      session: updated,
      billing: resolution,
      serviceLocation: location,
      billingAddressNote:
        'Claims bill under the linked office address (billing_office_location_id); service location POS is stored on the encounter/note.'
    });
  } catch (e) {
    next(e);
  }
};

export const listClinicalInterventions = async (req, res, next) => {
  try {
    const agencyId = parseIntValue(req.query.agencyId);
    if (!agencyId) return res.status(400).json({ error: { message: 'agencyId is required' } });
    await ClinicalEligibilityService.ensureAgencyAccess({ reqUser: req.user, agencyId });
    const catalog = await ClinicalInterventionCatalog.listMerged({
      agencyId,
      userId: req.user.id
    });
    return res.json(catalog);
  } catch (e) {
    next(e);
  }
};

export const addClinicalInterventions = async (req, res, next) => {
  try {
    const agencyId = parseIntValue(req.body.agencyId);
    if (!agencyId) return res.status(400).json({ error: { message: 'agencyId is required' } });
    await ClinicalEligibilityService.ensureAgencyAccess({ reqUser: req.user, agencyId });
    const scope = String(req.body.scope || 'user').toLowerCase() === 'agency' ? 'agency' : 'user';
    const role = String(req.user?.role || '').toLowerCase();
    if (scope === 'agency' && !['admin', 'super_admin', 'support'].includes(role)) {
      return res.status(403).json({
        error: { message: 'Only admin, super admin, or support can add agency default interventions.' }
      });
    }
    const names = Array.isArray(req.body.names)
      ? req.body.names
      : String(req.body.name || req.body.names || '')
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
    const catalog = await ClinicalInterventionCatalog.addMany({
      agencyId,
      userId: scope === 'agency' ? 0 : req.user.id,
      names,
      createdByUserId: req.user.id
    });
    return res.json(catalog);
  } catch (e) {
    next(e);
  }
};

export const createClinicalNoteAddendum = async (req, res, next) => {
  try {
    const noteId = parseIntValue(req.params.noteId);
    const bodyText = String(req.body.body || req.body.addendum || '').trim();
    if (!noteId || !bodyText) {
      return res.status(400).json({ error: { message: 'Note id and addendum text are required.' } });
    }
    const note = await ClinicalNote.findById(noteId);
    if (!note || note.is_deleted) return res.status(404).json({ error: { message: 'Note not found' } });
    await ClinicalEligibilityService.ensureAgencyAccess({ reqUser: req.user, agencyId: note.agency_id });
    if (!note.provider_signed_at) {
      return res.status(400).json({ error: { message: 'Addenda can be attached after the note is signed.' } });
    }
    const policy = await resolveNoteDocumentationPolicy(note);
    if (![Number(note.created_by_user_id), Number(note.provider_signed_by_user_id), policy.supervisorUserId].includes(Number(req.user.id))) {
      return res.status(403).json({ error: { message: 'Only the note author or assigned supervisor can add a clinical amendment.' } });
    }
    assertClinicalSigner(req.user);
    if (req.body.serviceLines !== undefined || !['addendum','late_entry'].includes(req.body.entryKind)) {
      return res.status(409).json({error:{message:'Create a linked amended version for corrections to signed content or billing details. Addenda add independently signed information.'}});
    }
    const addition = await appendRevisionAddendum({noteId,agencyId:note.agency_id,actorUserId:req.user.id,
      body:bodyText,entryKind:req.body.entryKind,reason:req.body.reason,authorAttested:req.body.authorAttested,requestId:req.body.requestId});
    await logAuditEvent(req, {agencyId:note.agency_id,actionType:'clinical_note_addendum_added',targetType:'clinical_note',targetId:noteId,
      metadata:{noteId,clientId:Number(note.client_id),revisionId:addition.revisionId,signatureId:addition.signatureId,contentHash:addition.contentHash}});
    return res.status(201).json({addenda:await listNoteAddenda(noteId),addition,supervisorSignoffRequired:false,claimTransmitted:false});
  } catch (e) {
    next(e);
  }
};

export const getTreatmentPlanRenewalPolicy = async (req, res, next) => {
  try {
    const agencyId = Number(req.params.agencyId);
    await ClinicalEligibilityService.ensureAgencyAccess({ reqUser: req.user, agencyId });
    res.json({ policy: await loadRenewalPolicy(agencyId) });
  } catch (e) { next(e); }
};
export const saveTreatmentPlanRenewalPolicy = async (req, res, next) => {
  try {
    const agencyId = Number(req.params.agencyId);
    await ClinicalEligibilityService.ensureAgencyAccess({ reqUser: req.user, agencyId });
    if (!['admin', 'super_admin'].includes(req.user.role)) return res.status(403).json({ error: { message: 'Agency administrator access required.' } });
    const p = req.body;
    if (typeof p.flagEnabled !== 'boolean' || typeof p.forceUpdate !== 'boolean' || !Number.isInteger(p.flagAfterDays) || !Number.isInteger(p.renewAfterDays) || p.flagAfterDays < 1 || p.renewAfterDays < p.flagAfterDays || p.renewAfterDays > 3650 || (p.renewByDate && (!/^\d{4}-\d{2}-\d{2}$/.test(p.renewByDate) || !Number.isFinite(Date.parse(p.renewByDate))))) {
      return res.status(400).json({ error: { message: 'Use valid renewal settings: flag days must be between 1 and the renewal interval (up to 3650 days).' } });
    }
    if (p.requireApprovedPlanForNotes !== undefined && typeof p.requireApprovedPlanForNotes !== 'boolean') {
      return res.status(400).json({ error: { message: 'Choose whether an approved plan is required for progress notes.' } });
    }
    const existingPolicy = await loadRenewalPolicy(agencyId);
    const videoUrl = treatmentPlanImportVideoUrl(p.importReviewVideoUrl);
    if (p.importReviewVideoUrl != null && p.importReviewVideoUrl !== '' && !videoUrl) {
      return res.status(400).json({ error: { message: 'Use an HTTPS link for the Bring Up to Date video.' } });
    }
    const importReviewVideoUrl = p.importReviewVideoUrl === undefined
      ? existingPolicy.importReviewVideoUrl : videoUrl;
    const policy = { importReviewVideoUrl, requireApprovedPlanForNotes: p.requireApprovedPlanForNotes ?? existingPolicy.requireApprovedPlanForNotes, flagEnabled: p.flagEnabled, forceUpdate: p.forceUpdate, flagAfterDays: p.flagAfterDays, renewAfterDays: p.renewAfterDays, renewByDate: p.renewByDate || null };
    await pool.execute("UPDATE agencies SET treatment_plan_max_age_days = ?, feature_flags = JSON_SET(COALESCE(feature_flags, JSON_OBJECT()), '$.treatmentPlanRenewal', CAST(? AS JSON)) WHERE id = ?", [policy.renewAfterDays, JSON.stringify(policy), agencyId]);
    res.json({ policy });
  } catch (e) { next(e); }
};

async function shareSavedPlanToGuardians(plan, actorUserId) {
  try {
    await (await import('../services/guardianPlanDelivery.service.js')).queueGuardianPlanDelivery(plan);
    const { shareGuardianPlanRevision } = await import('../services/guardianPlanProgress.service.js');
    return await shareGuardianPlanRevision({ plan, actorUserId, notify:false });
  } catch (error) {
    console.warn('[treatment-plan] Guardian sharing needs a retry:', error?.code || error?.status || 'unavailable');
    return { shared: 0, needsRetry: true, message: 'The plan was saved. Portal review is pending and will resume automatically when an authorized recipient and delivery are ready.' };
  }
}
