import { noteServiceProviderId } from '../utils/clinicalNoteAttribution.js';
import {clinicalNoteDiagnosisCodes} from './clinicalNoteDiagnosisSnapshot.js';
import {hasReviewedExtendedPsychotherapy} from '../utils/noteAidBillingAddons.js';
import clinicalPool from '../config/clinicalDatabase.js';
import {linkedServiceRelationship,resolveLinkedServiceBilling,linkedServiceLineBlockers} from '../../../frontend/src/navigation/linkedServiceBilling.js';
import { getEffectiveNote, getRevisionSummary, hasPendingRevision, ensureLegacyVersion, ensureOriginalRevision } from './clinicalNoteVersion.service.js';
import { parseObject, policyError, dateOnly } from './supervisedBillingPolicy.service.js';
import { assertClinicalBillingApproval } from './billingClinicalApproval.service.js';
import {isScheduleDerived99051Decision} from '../utils/scheduleDerived99051Decision.js';

export const PENDING_CLINICAL_REVISION_HOLD = 'A clinical amendment is pending clinical approval. Claim transmission is paused.';

// Billing always reads the approved snapshot. The live encounter is only a
// fallback for legacy documents which have not acquired a version snapshot.
export async function getApprovedClinicalContext({ note, session = null }, db = clinicalPool) {
  if (note?.provider_signed_at) {
    const summary = await getRevisionSummary({ noteId: note.id, agencyId: note.agency_id }, db);
    if (!summary.originalRevisionId) {
      if (typeof db.getConnection === 'function') await ensureLegacyVersion({ noteId: note.id, agencyId: note.agency_id }, db);
      else {
        let originalSession = session;
        if (!originalSession && note.clinical_session_id) {
          const [[storedSession]] = await db.execute('SELECT * FROM clinical_sessions WHERE id=? AND agency_id=?', [note.clinical_session_id, note.agency_id]);
          originalSession = storedSession;
        }
        await ensureOriginalRevision({ db, note, session: originalSession || {} });
      }
    }
  }
  const approved = await getEffectiveNote({ note, session }, db);
  const context = approved.clinical_version_encounter_context;
  const effectiveSession = { ...(session || {}) };
  if (context && typeof context === 'object') {
    const aliases = {
      durationMinutes: 'duration_minutes', placeOfService: 'place_of_service', serviceLocationId: 'service_location_id',
      billingOfficeLocationId: 'billing_office_location_id', sourceTimezone: 'source_timezone', timeZone: 'source_timezone',
      providerUserId: 'provider_user_id',
      scheduledStartAt: 'scheduled_start_at', scheduledEndAt: 'scheduled_end_at', serviceCode: 'service_code',
      metadataJson: 'metadata_json', isTelehealth: 'is_telehealth'
    };
    const allowed = new Set(['duration_minutes', 'place_of_service', 'service_location_id', 'billing_office_location_id', 'source_timezone', 'scheduled_start_at', 'scheduled_end_at', 'service_code', 'metadata_json', 'is_telehealth', 'provider_user_id', 'rendering_provider_user_id']);
    for (const [key, value] of Object.entries(context)) {
      const target = aliases[key] || key;
      if (allowed.has(target)) effectiveSession[target] = value;
    }
    if (context.locationLabel !== undefined) effectiveSession.metadata_json = { ...parseObject(effectiveSession.metadata_json), locationLabel: context.locationLabel };
    if (context.dateOfService !== undefined) effectiveSession.metadata_json = { ...parseObject(effectiveSession.metadata_json), serviceDate: context.dateOfService };
    if (context.renderingProviderUserId !== undefined) {
      effectiveSession.rendering_provider_user_id = context.renderingProviderUserId;
      if (context.providerUserId == null) effectiveSession.provider_user_id = noteServiceProviderId(note) || context.renderingProviderUserId;
    }
  }
  return { note: approved, session: effectiveSession, version: clinicalVersionReference(approved) };
}

export function clinicalVersionReference(note) {
  return {
    revisionId: Number(note?.clinical_version_id) || null,
    revisionNumber: Number(note?.clinical_version_number) || null,
    contentHash: note?.clinical_version_content_hash || null
  };
}

export function clinicalClaimForReview(claim, effective) {
  return { ...effective, place_of_service: claim?.place_of_service };
}

export function approvedVersionBillingBlockers({ note, claim, lines, session = {}, diagnosisCodes = null,afterHoursDecision=null }) {
  const psychotherapyUnits = (lines || []).reduce((units,line) => units + (line.procedure_code === '90834' ? Number(line.units || 1) : 0),0);
  const incompatibleComplexity = (lines || []).some(line => line.procedure_code === '90785')
    && (psychotherapyUnits > 1 || lines.some(line => ['90839', '90840'].includes(line.procedure_code)));
  const blockers = [];
  const encounterMetadata = parseObject(session.metadata_json);
  const minutes = Number(encounterMetadata.actualTreatmentTime?.durationMinutes);
  if (minutes >= 75 && psychotherapyUnits > 0 && (psychotherapyUnits !== 2 || !hasReviewedExtendedPsychotherapy(encounterMetadata,session.service_code,minutes))) {
    blockers.push('Review the payer policy and confirm two units on the corrected psychotherapy encounter.');
  }
  if (incompatibleComplexity) blockers.push('Remove interactive complexity (90785) from extended two-unit psychotherapy or crisis services.');
  if (!note?.clinical_version_id) return blockers;
  const metadata = parseObject(note.metadata_json);
  const serviceDate = dateOnly(metadata.dateOfService || metadata.date_of_service || note.clinical_version_encounter_context?.dateOfService || parseObject(session.metadata_json).serviceDate);
  if (serviceDate && serviceDate !== dateOnly(claim.date_of_service)) blockers.push('The claim service date differs from the latest approved clinical version.');
  if (serviceDate && lines.some(line => line.service_date && dateOnly(line.service_date) !== serviceDate)) blockers.push('Claim line dates differ from the latest approved clinical version.');
  const frozenDiagnoses = clinicalNoteDiagnosisCodes(note);
  const expectedDiagnoses = frozenDiagnoses.length ? frozenDiagnoses : diagnosisCodes;
  if (Array.isArray(expectedDiagnoses) && expectedDiagnoses.length) {
    let claimDiagnoses = claim.diagnosis_codes_json || [];
    if (typeof claimDiagnoses === 'string') { try { claimDiagnoses = JSON.parse(claimDiagnoses); } catch { claimDiagnoses = []; } }
    const normalized = codes => Array.isArray(codes) ? codes.map(code => String(code).trim().toUpperCase()).filter(Boolean) : [];
    if (JSON.stringify(normalized(expectedDiagnoses)) !== JSON.stringify(normalized(claimDiagnoses))) blockers.push('The claim diagnoses differ from the latest approved clinical version.');
  }
  const serviceCode = String(metadata.serviceCode || session.service_code || '').toUpperCase();
  const relation=linkedServiceRelationship(serviceCode);
  const linked=relation && !relation.isAddon?resolveLinkedServiceBilling(serviceCode,metadata.structuredChart?.durationMinutes ?? metadata.durationMinutes ?? session.duration_minutes,{modifiers:metadata.modifiers}):null;
  if(linked)blockers.push(...linkedServiceLineBlockers(lines,metadata.structuredChart?.durationMinutes ?? metadata.durationMinutes ?? session.duration_minutes,serviceCode));
  const primaryLines = lines.filter(line => String(line.procedure_code || '').toUpperCase() === serviceCode);
  if (serviceCode && primaryLines.length !== 1) blockers.push('The claim service code differs from the latest approved clinical version.');
  if (serviceCode && metadata.billingPrimaryUnits != null && primaryLines.reduce((sum, line) => sum + Number(line.units), 0) !== Number(metadata.billingPrimaryUnits)) blockers.push('The claim units differ from the latest approved clinical version.');
  const placeOfService = metadata.structuredChart?.placeOfService || session.place_of_service;
  if (placeOfService && String(claim.place_of_service) !== String(placeOfService)) blockers.push('The claim place of service differs from the latest approved clinical version.');
  const derived99051=isScheduleDerived99051Decision(afterHoursDecision)
    &&Number(afterHoursDecision.binding.noteId)===Number(note.id)
    &&Number(afterHoursDecision.binding.approvedRevisionId)===Number(note.clinical_version_id)
    &&afterHoursDecision.binding.approvedContentHash===(note.clinical_version_content_hash||null)
    &&(!session.id||Number(afterHoursDecision.binding.clinicalSessionId)===Number(session.id));
  if(derived99051){const matching=lines.filter(line=>String(line.procedure_code||'').toUpperCase()==='99051');if(afterHoursDecision.included?matching.length!==1||Number(matching[0].units)!==1:matching.length!==0)blockers.push('The99051 line differs from the verified approved-encounter schedule policy.');}
  if (Array.isArray(metadata.billingAddons) || linked) {
    const expected = new Map();
    for (const addon of [...(metadata.billingAddons || []).filter(addon=>!linked || String(addon.code || addon.serviceCode || '').toUpperCase()!==relation.addon),...(linked?.addons || [])]) {
      const code = String(addon.serviceCode || addon.service_code || addon.code || '').toUpperCase();
      if (code) expected.set(code, (expected.get(code) || 0) + Number(addon.units || 1));
    }
    if(derived99051){expected.delete('99051');if(afterHoursDecision.included)expected.set('99051',1);}
    const actual = new Map();
    for (const line of lines.filter(line => String(line.procedure_code || '').toUpperCase() !== serviceCode)) {
      const code = String(line.procedure_code || '').toUpperCase();
      actual.set(code, (actual.get(code) || 0) + Number(line.units));
    }
    if (expected.size !== actual.size || [...expected].some(([code, units]) => actual.get(code) !== units)) blockers.push('The claim add-on services differ from the latest approved clinical version.');
  }
  return blockers;
}

export async function clinicalVersionBillingState({ noteId, agencyId }, db = clinicalPool) {
  const summary = await getRevisionSummary({ noteId, agencyId }, db);
  return { ...summary, pending: !!summary.pendingRevisionId, blockers: summary.pendingRevisionId ? [PENDING_CLINICAL_REVISION_HOLD] : [] };
}

// Call under the same note lock used to queue transmission. Amendment writes
// take that lock too, closing the gap between preflight and queueing a claim.
export async function assertClinicalVersionSubmission({ noteId, agencyId, expectedRevisionId, expectedContentHash }, db = clinicalPool) {
  if (await hasPendingRevision({ noteId, agencyId }, db)) throw policyError(409, PENDING_CLINICAL_REVISION_HOLD);
  const summary = await getRevisionSummary({ noteId, agencyId }, db);
  if (Number(summary.effectiveRevisionId) !== Number(expectedRevisionId) || !expectedContentHash || summary.effectiveRevision?.contentHash !== expectedContentHash) throw policyError(409, 'The approved clinical version changed. Review the claim again.');
  await assertClinicalBillingApproval({ noteId, agencyId }, db);
  return summary.effectiveRevision;
}
