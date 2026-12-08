import { noteServiceProviderId } from '../utils/clinicalNoteAttribution.js';
import { approvedH0004Units, checkH0004Lines } from '../services/h0004ClaimUnits.service.js';
import { assignedServiceScopeBlockers } from '../services/clientPayerServiceEligibility.service.js';
import {requireTestingEligibility} from '../services/testingEligibility.service.js';
import {requiresTestingRole} from '../content/testingServicePolicy.js';
import { assertConfiguredTestingReferenceCodes } from '../services/testingCatalogClaimGuard.service.js';
import { attachClaimReferences } from '../services/clinicalClaimReferences.service.js';
import { closeUnsubmittedClaim } from '../services/claimClosure.service.js';
import { assertClinicalWorkActive, visibleClinicalWork } from '../services/clinicalWorkArchiveRead.service.js';
import { determineLicenseStatus } from '../utils/credentialNormalization.js';
import { listPayerSetupRequests } from '../services/payerSetupCatalog.service.js';
import {loadBillingPayerRules,evaluateClientBillingPayerRules,programForPolicy} from '../services/billingPayerRules.service.js';
import {deriveCredentialTierForProvider} from '../utils/credentialNormalization.js';
import {filterServiceCodesForCredential,loadCredentialOverrides,grantedServiceCodesForProvider} from '../services/billingRules.service.js';
import {linkedServiceLineBlockers} from '../../../frontend/src/navigation/linkedServiceBilling.js';
import { loadClaimFamily, claimRecordId } from '../services/claimFamily.service.js';
import { serviceDetailBillingBlockers } from '../services/clinicalSupervisorReview.service.js';
import { getApprovedClinicalContext, approvedVersionBillingBlockers, clinicalClaimForReview, clinicalVersionReference } from '../services/clinicalNoteVersionBilling.service.js';
import {reviewClaim99051Policy,savedClinicalFunding} from '../services/clinicalAfterHours.service.js';
import { approvedClinicalClaimPlan, claimDiffersFromApprovedVersion, reconcileApprovedClinicalClaim } from '../services/clinicalClaimVersionReconciliation.service.js';
import { checkSuperviseePayerEligibility } from '../services/credentialPayerEligibility.service.js';
import { screeningClaimBlockers } from '../services/h0002ScreeningRules.js';
import crypto from 'node:crypto';
import { providerBillingNpi } from '../services/providerBillingNpi.service.js';
import { providerBillingRolloutReview } from '../services/providerBillingRollout.service.js';
import { hasPendingClaimChange,previouslyTransmitted,claimChangeRequests,resolveServiceChange } from '../services/claimServiceChanges.service.js';
import clinicalPool from '../config/clinicalDatabase.js';
import pool from '../config/database.js';
import { resolveDocumentationPolicy, resolveNoteDocumentationPolicy, loadPayerPolicy, evaluateSupervisedBilling, isNonBillableDocument } from '../services/supervisedBillingPolicy.service.js';
import { claimDocumentation, reviewSourceHash, currentClaimContentReview, runClaimContentReview } from '../services/claimContentReview.service.js';
import ClinicalEligibilityService from '../services/clinicalEligibility.service.js';
import { readClientInsurance } from '../services/clientInsurance.service.js';
import { evaluateClaimReadiness } from '../services/clinicalClaimReadiness.service.js';
import { documentationScope, getClientDocumentationReadiness } from '../services/clientDocumentationReadiness.service.js';
import { resolveClaimMdConnection } from '../services/claimMdConnection.service.js';
import { buildClaimMdJsonClaim, fetchPayers, requestEnrollment } from '../services/claimMd.service.js';
import { secondaryInsurance, readSecondaryAdjudication, applySecondaryAdjudication, prepareSecondaryClaim,externalPrimaryCharges,externalPrimarySourceHash } from '../services/secondaryClaim.service.js';
import {validateClaimAdjudicationEvidence} from '../services/claimAdjudicationEvidence.service.js';
import { asList, claimReviewHash, claimEventHistory, claimFamilyHistory, safeEnrollmentUrl, taxIdHash, recordClaimEvent } from '../services/claimMdWorkflow.service.js';
import { applyBillingClaimOverrides } from '../services/applyBillingClaimOverrides.service.js';
import { listClaimMdBillingProfiles, getClaimMdBillingProfile, resolveClaimMdBillingProfile, describeClaimServiceSite, assertClaimBillingNpi } from '../services/claimMdBillingProfile.service.js';

const claimMetadata = claim => { try { return typeof claim.metadata_json === 'string' ? JSON.parse(claim.metadata_json) || {} : claim.metadata_json || {}; } catch { return {}; } };
const claimOfficeId = claim => Number(claimMetadata(claim).billingOfficeOverride?.officeId) || null;
const fail = (status, message) => Object.assign(new Error(message), { status });
async function agencyFor(req) {
  const agencyId = Number(req.body?.agencyId || req.query?.agencyId);
  if (!Number.isSafeInteger(agencyId) || agencyId < 1) throw fail(400, 'A valid agencyId is required');
  await ClinicalEligibilityService.ensureAgencyAccess({ reqUser: req.user, agencyId });
  return agencyId;
}

async function claimRenderingIdentity({agencyId, providerId, policy, payer, claim, note}) {
  const [users] = await pool.execute(`SELECT u.id,u.first_name,u.last_name,u.credential,u.role,u.title,u.employment_type,ua.agency_role
    FROM users u LEFT JOIN user_agencies ua ON ua.user_id=u.id AND ua.agency_id=?
    WHERE u.id IN (?,?)`, [agencyId,providerId,policy.supervisorUserId || 0]);
  await Promise.all(users.map(async u => { u.npi = await providerBillingNpi({ agencyId, userId: u.id, coreNpi: u.npi }); }));
  const person = id => { const u=users.find(r=>Number(r.id)===Number(id)); return u?{id:Number(u.id),firstName:u.first_name,lastName:u.last_name,npi:u.npi || null,profileLicenseStatus:determineLicenseStatus(u).status}:null; };
  const configuredPayerPolicy = await loadPayerPolicy(agencyId, payer?.payerId, payer?.planType);
  const payerPolicy = { ...configuredPayerPolicy, coloradoMedicaid: configuredPayerPolicy?.coloradoMedicaid === true || payer?.payerId === 'COCHA' };
  const supervision = evaluateSupervisedBilling({ policy,payerPolicy,dateOfService:claim.date_of_service,serviceProvider:person(providerId),supervisor:person(policy.supervisorUserId),note });
  return {users,supervision,payerPolicy};
}

async function draftClaimNpiDefaults({agencyId,claim,billingOfficeId,note,session}) {
  if (previouslyTransmitted(claim) || (claim.billing_npi && claim.rendering_npi)) return {};
  const sourceInsurance = await readClientInsurance(claim.client_id, agencyId);
  const payer = Number(claim.payer_sequence || 1)===2 ? sourceInsurance?.secondary : sourceInsurance?.primary;
  const result = {};
  if (!claim.billing_npi) {
    const overrides=await applyBillingClaimOverrides({agencyId,claimId:claim.id,clientId:claim.client_id,
      payerId:payer?.payerId,planType:payer?.planType,dateOfService:claim.date_of_service});
    const officeId=Number(overrides.billingOfficeLocationId) || billingOfficeId;
    if (officeId) {
      const profile=await getClaimMdBillingProfile(agencyId,officeId,{requireComplete:false});
      const billingNpi=overrides.billingNpi || profile.billingNpi;
      if (billingNpi) {
        assertClaimBillingNpi(profile,billingNpi);
        result.billingNpi=billingNpi;
        result.billingOfficeId=officeId;
      }
    }
  }
  if (!claim.rendering_npi && note && session) {
    const policy=await resolveNoteDocumentationPolicy(note);
    const providerId=Number(session.provider_user_id || session.rendering_provider_user_id);
    if (providerId) {
      const {supervision}=await claimRenderingIdentity({agencyId,providerId,policy,payer,claim,note});
      const mayResolve=policy.billingMode!=='billing_supervisor' || supervision.rule?.mappingVerified===true;
      if (mayResolve && /^\d{10}$/.test(supervision.renderingProvider?.npi || '')) result.renderingNpi=supervision.renderingProvider.npi;
    }
  }
  return result;
}

// Same preparation function is used at review and transmission, so changed source data invalidates approval.
export async function prepareClaimReview(agencyId, claimId) {
  const [[claim]] = await clinicalPool.execute('SELECT * FROM clinical_claims WHERE id = ? AND agency_id = ? AND is_deleted = 0', [claimId, agencyId]);
  if (!claim) throw fail(404, 'Claim not found');
  await assertClinicalWorkActive({ claimId: claim.id, clinical_session_id: claim.clinical_session_id });
  await attachClaimReferences([claim], clinicalPool);
  const family=await loadClaimFamily(agencyId,claimId);
  claim.claim_reference=family.claimReference;
  claim.patient_control_number=family.patientControlNumber;
  const [lines] = await clinicalPool.execute('SELECT * FROM clinical_claim_lines WHERE clinical_claim_id = ? ORDER BY line_number', [claimId]);
  const readiness = await evaluateClaimReadiness({ agencyId, clientId: claim.client_id, clinicalSessionId: claim.clinical_session_id, clinicalNoteId: claim.clinical_note_id, requireSignedNote: true });
  try { await assertConfiguredTestingReferenceCodes({agencyId,serviceCodes:lines.map(line=>line.procedure_code||line.service_code)}); }
  catch(error) { if (![403,409].includes(error.status)) throw error; readiness.blockers.push(error.message);readiness.ready=false; }
  if(lines.some(line=>requiresTestingRole(line.procedure_code||line.service_code))) {
    const [[session]]=await clinicalPool.execute('SELECT provider_user_id,scheduled_start_at FROM clinical_sessions WHERE id=? AND agency_id=?',[claim.clinical_session_id,agencyId]);
    try { await requireTestingEligibility({agencyId,userId:Number(session?.provider_user_id),serviceCodes:lines.map(line=>line.procedure_code||line.service_code),clientId:claim.client_id,serviceDate:session?.scheduled_start_at||claim.service_date}); }
    catch(error) { if(error.status!==403)throw error;readiness.blockers.push(error.message);readiness.ready=false; }
  }
  if(claimRecordId(family.current)!==Number(claimId))readiness.blockers.push('A newer submission attempt exists for this claim. Open the current attempt from the claim history.');
  if (!claim.clinical_note_id || lines.some(line => Number(line.clinical_note_id) !== Number(claim.clinical_note_id))) throw fail(409, 'Every service line must be linked to this claim’s signed note');
  const sourceInsurance = await readClientInsurance(claim.client_id, agencyId);
  const billingPayerRules=await loadBillingPayerRules(agencyId);
  const secondary = Number(claim.payer_sequence || 1) === 2;
  const cob = secondary ? readSecondaryAdjudication(claim, sourceInsurance,{medicaidSecondary:programForPolicy(sourceInsurance?.secondary,billingPayerRules).program==='medicaid'}) : null;
  if(!secondary && !claim.claimmd_submitted_at){
    const [[externalReview]]=await clinicalPool.execute("SELECT id FROM claimmd_claim_events WHERE agency_id=? AND clinical_claim_id=? AND event_type='external_primary_adjudication_recorded' LIMIT 1",[agencyId,claimId]);
    if(externalReview)readiness.blockers.push('This primary was reported submitted externally with ERA/EOB proof. Do not send it again from the app. Continue through its linked secondary claim.');
  }
  if (secondary) {
    await validateClaimAdjudicationEvidence({agencyId,claimId:claim.parent_claim_id,clientId:claim.client_id,evidenceIds:cob.evidence.map(file=>file.id)},clinicalPool);
    const [[parent]] = await clinicalPool.execute('SELECT id,client_id,clinical_session_id,billing_revision,is_deleted,claim_lifecycle,date_of_service FROM clinical_claims WHERE id=? AND agency_id=?',[claim.parent_claim_id,agencyId]);
    if (!parent || parent.is_deleted || parent.claim_lifecycle==='void' || Number(parent.client_id)!==Number(claim.client_id) || Number(parent.clinical_session_id)!==Number(claim.clinical_session_id) || Number(parent.billing_revision)!==cob.parentBillingRevision) throw fail(409,'The primary claim changed. Reconcile it and review the secondary adjudication again');
    if(cob.source==='external_primary'){
      const [sourceLines]=await clinicalPool.execute('SELECT * FROM clinical_claim_lines WHERE clinical_claim_id=? ORDER BY line_number',[claim.parent_claim_id]);
      if(externalPrimarySourceHash(sourceInsurance.primary.payerId,externalPrimaryCharges(parent,sourceLines))!==cob.externalSourceHash)throw fail(409,'The external primary service lines changed. Re-review the ERA/EOB and its proof before secondary billing.');
      readiness.warnings.push('Primary adjudication was entered from an external submission with uploaded proof. The app did not transmit the primary claim.');
    }
  }
  const insurance = secondary ? secondaryInsurance(sourceInsurance) : sourceInsurance;
  const { listCoverageEvidence, coverageReviewBlockers } = await import('../services/coverageVerification.service.js');
  const coverageEvidence = await listCoverageEvidence({agencyId,clientId:claim.client_id,serviceDate:claim.date_of_service});
  readiness.blockers.push(...coverageReviewBlockers({insurance:sourceInsurance,...coverageEvidence}));
  const clientDocumentation = await getClientDocumentationReadiness({ agencyId, clientId: claim.client_id, scope: documentationScope(lines.map(line => line.procedure_code)), serviceDate: claim.date_of_service });
  readiness.clientDocumentation = clientDocumentation;
  readiness.checks.clientDocumentationVerified = clientDocumentation.ready;
  readiness.blockers.push(...clientDocumentation.blockers);
  const documentation = await claimDocumentation(agencyId, claim);
  readiness.blockers.push(...screeningClaimBlockers(documentation.note,claim,lines));
  documentation.note.latest_addendum_at = documentation.addenda.at(-1)?.created_at || null;
  const [[liveSession]] = await clinicalPool.execute('SELECT * FROM clinical_sessions WHERE id = ? AND agency_id = ?', [claim.clinical_session_id,agencyId]);
  const approvedContext = await getApprovedClinicalContext({ note: documentation.note, session: liveSession });
  const session = approvedContext.session;
  documentation.note = approvedContext.note;
  const billingMetadata=claimMetadata(documentation.note);
  if (String(billingMetadata.serviceCode || session?.service_code).toUpperCase() === 'H0004' || lines.some(line => line.procedure_code === 'H0004')) {
    try {
      if (String(billingMetadata.serviceCode || session?.service_code).toUpperCase() !== 'H0004') readiness.blockers.push('Review H0004 against the approved service code.');
      const { units } = await approvedH0004Units(agencyId, billingMetadata);
      checkH0004Lines(lines, units);
    } catch (error) {
      if (error.code !== 'H0004_UNITS_REVIEW') throw error;
      readiness.blockers.push(error.message);
    }
  }
  readiness.blockers.push(...linkedServiceLineBlockers(lines,billingMetadata.structuredChart?.durationMinutes || billingMetadata.durationMinutes || session?.duration_minutes,billingMetadata.serviceCode || session?.service_code));
  const providerId = Number(session?.provider_user_id || session?.rendering_provider_user_id);
  readiness.blockers.push(...await assignedServiceScopeBlockers({
    agencyId, providerUserId: providerId, dateOfService: claim.date_of_service,
    codes: lines.map(line => line.procedure_code || line.service_code)
  }));
  const rollout = await providerBillingRolloutReview({ agencyId, providerUserId: providerId, payerId: insurance?.primary?.payerId, serviceDate: claim.date_of_service });
  if (!rollout.ready) readiness.blockers.push(rollout.reason);
  const policy = await resolveNoteDocumentationPolicy(documentation.note);
  for (const serviceCode of new Set(lines.map(line => line.procedure_code))) {
    const linePolicy = await resolveDocumentationPolicy(agencyId, providerId, pool, { serviceCode, dateOfService: claim.date_of_service });
    if (linePolicy.supervisorUserId !== policy.supervisorUserId || linePolicy.billingMode !== policy.billingMode)
      readiness.blockers.push('Services with different billing supervisors need separately documented encounters and claims.');
  }
  const { users, supervision, payerPolicy } = await claimRenderingIdentity({
    agencyId, providerId, policy, payer: insurance?.primary, claim, note: documentation.note
  });
  const treatingUser=users.find(user=>Number(user.id)===providerId);
  const [credentialOverrides,providerGrants]=await Promise.all([loadCredentialOverrides('CO'),grantedServiceCodesForProvider(agencyId,providerId)]);
  const credentialTier=deriveCredentialTierForProvider(treatingUser);
  const permitted=new Set(filterServiceCodesForCredential(lines.map(line=>line.procedure_code),credentialTier,credentialOverrides,providerGrants));
  supervision.providerCodePermissions={credentialTier,grants:providerGrants,rules:[...credentialOverrides]};
  for(const line of lines)if(!permitted.has(line.procedure_code))readiness.blockers.push(`${line.procedure_code} is not enabled for the treating provider. Review their billing rules and individual grants.`);
  const payerServiceRules=evaluateClientBillingPayerRules({rules:billingPayerRules,insurance:sourceInsurance,credentialTier,serviceCodes:lines.map(line=>line.procedure_code),dateOfService:claim.date_of_service,payerSequence:secondary?2:1});
  supervision.payerServiceRules=payerServiceRules;
  readiness.blockers.push(...payerServiceRules.blockers);
  readiness.warnings.push(...(payerServiceRules.warnings || []));
  if (rollout.entry?.requiresSupervision && (Number(policy.supervisorUserId) !== Number(rollout.entry.supervisorUserId) || policy.billingMode !== 'billing_supervisor' || !supervision.rule?.mappingVerified))
    readiness.blockers.push('Complete the provider’s assigned supervisor and dated payer billing rule before submission.');
  if (policy.billingMode === 'billing_supervisor') {
    supervision.payerCredentialEligibility = await checkSuperviseePayerEligibility({ agencyId, supervisorId: policy.supervisorUserId, payerId: insurance?.primary?.payerId });
    if (!supervision.payerCredentialEligibility.allowed) supervision.blockers.push(supervision.payerCredentialEligibility.reason);
  }
  if (Number(noteServiceProviderId(documentation.note)) !== providerId) supervision.blockers.push('The signed note author does not match the treating service provider');
  // Older notes used is_billable=0 to represent a cosign hold. Policy now owns that hold.
  if (documentation.note.provider_signed_at && !isNonBillableDocument(documentation.note) && policy.supervisorUserId) readiness.blockers = readiness.blockers.filter(b=>b!=='Note requires supervisor approval or is non-billable');
  const overrides = await applyBillingClaimOverrides({ agencyId, clientId: claim.client_id, claimId,
    placeOfService: claim.place_of_service, billingNpi: claim.billing_npi, taxonomyCode: claim.taxonomy_code, payerName: claim.payer_name,
    payerId: insurance?.primary?.payerId, planType: insurance?.primary?.planType, dateOfService: claim.date_of_service });
  const officeId = Number(overrides?.billingOfficeLocationId || 0) || claimOfficeId(claim);
  const billingProfile = officeId ? await getClaimMdBillingProfile(agencyId, officeId) : await resolveClaimMdBillingProfile(agencyId, claim.clinical_session_id);
  const { practice } = billingProfile;
  const effective = { ...claim, rendering_npi: supervision.renderingProvider?.npi || claim.rendering_npi, rendering_first_name: supervision.renderingProvider?.firstName, rendering_last_name: supervision.renderingProvider?.lastName,
    supervising_provider: supervision.emitSupervisor ? supervision.supervisingProvider : null,
    place_of_service: overrides?.placeOfService || claim.place_of_service, billing_npi: overrides?.billingNpi || claim.billing_npi || billingProfile.billingNpi, taxonomy_code: overrides?.taxonomyCode || claim.taxonomy_code };
  const clinicalClaim = clinicalClaimForReview(claim, effective);
  readiness.blockers.push(...await serviceDetailBillingBlockers(documentation.note,clinicalClaim,lines,undefined,session));
  const afterHoursPolicy=await reviewClaim99051Policy({claim,note:documentation.note,session,lines,billing:await savedClinicalFunding(session)});
  readiness.blockers.push(...afterHoursPolicy.blockers);
  readiness.blockers.push(...approvedVersionBillingBlockers({ note: documentation.note, claim: clinicalClaim, lines, session, diagnosisCodes: readiness.diagnosisCodes,afterHoursDecision:afterHoursPolicy.decision }));
  assertClaimBillingNpi(billingProfile, effective.billing_npi);
  const modifierRules = (overrides?.applied || []).filter(item => item.field === 'modifiers');
  const effectiveLines = modifierRules.length ? lines.map(line => {
    const match = modifierRules.find(item => !item.serviceCode || String(item.serviceCode).toUpperCase() === String(line.procedure_code || '').toUpperCase());
    return match ? { ...line, modifiers_json: String(match.to || '').split(/[,\s]+/).filter(Boolean) } : line;
  }) : lines;
  let payload = null;
  let payloadIssue = null;
  try {
    const basePayload = buildClaimMdJsonClaim(effective, effectiveLines, { insurance, practice, medicaid:programForPolicy(insurance?.primary,billingPayerRules).program==='medicaid' });
    payload = secondary ? applySecondaryAdjudication(basePayload,cob) : basePayload;
  } catch (error) {
    if (error.status !== 409) throw error;
    payloadIssue = { message: error.message, fields: error.missingFields || [] };
    readiness.blockers.push(error.message);
  }
  readiness.payloadIssue = payloadIssue;
  readiness.coverageBlockers = coverageReviewBlockers({insurance:sourceInsurance,...coverageEvidence});
  readiness.coverageVerified = readiness.coverageBlockers.length === 0;
  const coverageSummary = row => row ? { id: row.id, status: row.status, serviceDate: row.service_date, recordedAt: row.created_at } : null;
  readiness.coverageReview = { applicable: coverageSummary(coverageEvidence.review), latest: coverageSummary(coverageEvidence.latestReview) };
  readiness.insuranceIdentityVerified = sourceInsurance?.verifiedForClaims === true;
  readiness.payerPolicyVerified = !!supervision.rule?.mappingVerified;
  readiness.payer = { payerId: insurance?.primary?.payerId || '', planType: insurance?.primary?.planType || '' };
  const sourceHash = reviewSourceHash({ documentation, payload, supervision, overrides: overrides?.applied || [], revision:claim.billing_revision });
  const aiReview = await currentClaimContentReview(agencyId,claimId,sourceHash);
  const history = aiReview.id ? await claimEventHistory(agencyId,claimId) : [];
  const resolutions = history.filter(e=>e.type==='ai_finding_resolution' && Number(e.reviewId)===Number(aiReview.id) && e.sourceHash===sourceHash);
  aiReview.findings = aiReview.findings.map(f=>({...f,resolution:resolutions.find(r=>r.findingId===f.id)||null}));
  const unresolved = aiReview.findings.filter(f=>f.severity==='blocker'&&!f.resolution);
  if(aiReview.status==='required')readiness.blockers.push('Run the AI content and claim consistency review');
  else if(unresolved.length)readiness.blockers.push(...unresolved.map(f=>f.message));
  else aiReview.status='passed';
  const [[clinicalReview]] = await pool.execute("SELECT outcome,content_hash FROM clinical_document_reviews WHERE agency_id = ? AND document_type = 'note' AND document_id = ? ORDER BY id DESC LIMIT 1",[agencyId,claim.clinical_note_id]);
  const reviewTargetsCurrentVersion = !clinicalReview?.content_hash || !documentation.note.clinical_version_id
    || clinicalReview.content_hash === documentation.note.clinical_version_content_hash
    || (Number(documentation.note.clinical_version_number) === 1 && clinicalReview.content_hash === documentation.note.legacy_review_content_hash);
  if(clinicalReview?.outcome==='changes_requested'&&reviewTargetsCurrentVersion)readiness.blockers.push('Supervisor requested documentation changes; obtain review after the amendment');
  readiness.blockers.push(...supervision.blockers);
  if(await hasPendingClaimChange(claim))readiness.blockers.push('Service-code changes await supervisor approval and billing review. Claim transmission is paused.');
  if(previouslyTransmitted(claim))readiness.blockers.push('Previously transmitted claim: reconcile payer status and use the payer-specific correction workflow; do not send another original.');
  readiness.warnings.push(...supervision.warnings,...aiReview.findings.filter(f=>f.severity==='warning').map(f=>f.message));
  readiness.ready=readiness.blockers.length===0;
  const serviceSite = await describeClaimServiceSite(agencyId, session);
  const contentReviewPolicy={coloradoMedicaidOversightU9:payerPolicy.coloradoMedicaid===true&&String(claim.date_of_service instanceof Date?claim.date_of_service.toISOString():claim.date_of_service).slice(0,10)>='2026-07-01'&&policy.billingMode==='billing_supervisor'&&supervision.rule?.mappingVerified===true};
  return { claim, lines, readiness, insurance, payload, documentation, supervision, aiReview, sourceHash, rollout, contentReviewPolicy, appliedOverrides:overrides?.applied || [], serviceSite,
    billingOffice: { id: billingProfile.officeId, name: billingProfile.officeName }, reviewHash: claimReviewHash({payload,sourceHash,scheduleDerived99051:afterHoursPolicy.decision?.binding||null,rolloutRevision:rollout.revision,coverageReviewId:coverageEvidence.review?.id||null,clientDocumentation:{sourceHash:clientDocumentation.sourceHash,reviewId:clientDocumentation.reviewId,scope:clientDocumentation.scope},aiReviewId:aiReview.id || null,resolutions:resolutions.map(r=>r.id)}) };
}

export async function createSecondaryClaim(req,res,next) {
  try { const agencyId=await agencyFor(req);res.status(201).json(await prepareSecondaryClaim({agencyId,parentClaimId:Number(req.params.claimId),actorUserId:req.user.id,adjudication:req.body.adjudication})); }
  catch(e){next(e);}
}

export async function getClaimServiceChanges(req,res,next) {
  try {
    const agencyId=await agencyFor(req);
    const [[claim]]=await clinicalPool.execute('SELECT * FROM clinical_claims WHERE id=? AND agency_id=? AND is_deleted=0',[req.params.claimId,agencyId]);
    if(!claim)throw fail(404,'Claim not found');
    res.json({changes:await claimChangeRequests(claim),revision:claim.billing_revision,lifecycle:claim.claim_lifecycle,previouslyTransmitted:previouslyTransmitted(claim)});
  }catch(e){next(e);}
}
export async function resolveClaimServiceChange(req,res,next) {
  try {const agencyId=await agencyFor(req);if(req.body.attested!==true)throw fail(400,'Attest to review of the amendment, claim and payment history');res.json(await resolveServiceChange({agencyId,claimId:Number(req.params.claimId),requestId:Number(req.params.requestId),actorUserId:req.user.id,action:req.body.action,reason:req.body.reason,reference:req.body.reference,charges:req.body.charges,lineDetails:req.body.lineDetails,revision:req.body.revision}));}catch(e){next(e);}
}

export async function reviewClaim(req, res, next) {
  try {
    const agencyId = await agencyFor(req);
    const claimId = Number(req.params.claimId);
    if (!Number.isSafeInteger(claimId) || claimId < 1) throw fail(400, 'Invalid claim ID');
    const prepared = await prepareClaimReview(agencyId, claimId);
    const familyHistory = await claimFamilyHistory(agencyId, claimId);
    res.json({ claimId, claimReference: prepared.claim.claim_reference, clientId: prepared.claim.client_id, dateOfService: prepared.claim.date_of_service, clinicalSessionId: prepared.claim.clinical_session_id, clinicalNoteId: prepared.claim.clinical_note_id,
      lifecycle: prepared.claim.claim_lifecycle, billingOffice: prepared.billingOffice, serviceSite: prepared.serviceSite, payload: prepared.payload, readiness: prepared.readiness, reviewHash: prepared.reviewHash,
      supervision:prepared.supervision,clinicalVersion:clinicalVersionReference(prepared.documentation.note),aiReview:prepared.aiReview,appliedOverrides:prepared.appliedOverrides,...familyHistory });
  } catch (e) { next(e); }
}

export async function runClaimAiReview(req,res,next) {
  try {
    const agencyId=await agencyFor(req),claimId=Number(req.params.claimId),prepared=await prepareClaimReview(agencyId,claimId);
    if(!prepared.payload)throw fail(409,'Complete the claim fields shown in review before running AI consistency review');
    if(!['draft','ready','rejected'].includes(prepared.claim.claim_lifecycle))throw fail(409,'Reconcile this submitted claim before reviewing a replacement');
    if(!prepared.documentation.note.provider_signed_at)throw fail(409,'Provider must sign before submission review');
    const result=await runClaimContentReview({agencyId,claimId,sourceHash:prepared.sourceHash,documentation:prepared.documentation,payload:prepared.payload,insurance:prepared.insurance,supervision:prepared.supervision,contentReviewPolicy:prepared.contentReviewPolicy,actorUserId:req.user.id});
    res.json({review:result});
  }catch(e){next(e);}
}
export async function resolveClaimAiFinding(req,res,next) {
  try {
    const agencyId=await agencyFor(req),claimId=Number(req.params.claimId),prepared=await prepareClaimReview(agencyId,claimId);
    const finding=prepared.aiReview.findings.find(f=>f.id===req.body.findingId);
    if(!['draft','ready','rejected'].includes(prepared.claim.claim_lifecycle)||Number(req.body.reviewId)!==Number(prepared.aiReview.id))throw fail(409,'Claim review changed. Reload before resolving findings.');
    if(!finding||!['place_of_service','modifiers'].includes(finding.category))throw fail(409,'Clinical findings require correction through an amendment/addendum and a new review');
    const reason=String(req.body.reason||'').trim(),reference=String(req.body.policyReference||'').trim();
    if(reason.length<10||reason.length>1000||reference.length<5||reference.length>1000)throw fail(400,'Document the payer exception reason and supporting policy/reference');
    await recordClaimEvent({agencyId,claimId,connectionId:prepared.claim.claimmd_connection_id||`agency:${agencyId}`,eventKey:`ai-resolution:${crypto.randomUUID()}`,eventType:'ai_finding_resolution',actorUserId:req.user.id,
      payload:{reviewId:prepared.aiReview.id,sourceHash:prepared.sourceHash,findingId:finding.id,reason,policyReference:reference}});
    res.json({ok:true});
  }catch(e){next(e);}
}

export async function claimHistory(req, res, next) {
  try {
    const agencyId = await agencyFor(req);
    const [[claim]] = await clinicalPool.execute('SELECT id FROM clinical_claims WHERE id = ? AND agency_id = ? AND is_deleted = 0', [req.params.claimId, agencyId]);
    if (!claim) throw fail(404, 'Claim not found');
    res.json(await claimFamilyHistory(agencyId,claim.id,{before:req.query.before || null}));
  } catch (e) { next(e); }
}

export async function closeClaimWithoutSubmission(req,res,next) {
  try {
    const agencyId=await agencyFor(req),claimId=Number(req.params.claimId);
    if(!Number.isSafeInteger(claimId)||claimId<1)throw fail(400,'A valid claim ID is required');
    res.json(await closeUnsubmittedClaim({agencyId,claimId,actorUserId:req.user.id,reason:req.body.reason,revision:req.body.revision}));
  } catch(error){next(error);}
}

export async function searchClaimMdPayers(req, res, next) {
  try {
    const agencyId = await agencyFor(req);
    const connection = await resolveClaimMdConnection(agencyId);
    const query = String(req.query.search || '').trim();
    const payerId = String(req.query.payerId || '').trim();
    if (payerId ? !/^[A-Za-z0-9_-]{1,32}$/.test(payerId) : query.length < 2 || query.length > 64) throw fail(400, 'Enter a payer ID or 2–64 characters of a payer name');
    const result = await fetchPayers({ agencyId, accountKey: connection.accountKey, ...(payerId ? {payerId} : {payerName: query}) });
    res.json({ payers: asList(result.payer).slice(0, 100) });
  } catch (e) { next(e); }
}

export async function startClaimMdEnrollment(req, res, next) {
  try {
    const agencyId = await agencyFor(req);
    const connection = await resolveClaimMdConnection(agencyId);
    // Enrollment setup must remain possible before live claim transmission is enabled.
    if (!connection.accountKey || !connection.connectionId) throw fail(409, 'Configure the agency Claim.MD connection first');
    const payerId = String(req.body.payerId || '').trim();
    const enrollmentType = String(req.body.enrollmentType || '');
    const profile = await getClaimMdBillingProfile(agencyId, req.body.billingOfficeLocationId);
    const npi = profile.billingNpi;
    if (!/^[A-Za-z0-9_-]{1,32}$/.test(payerId) || !['1500', 'era', 'elig'].includes(enrollmentType) || !/^\d{10}$/.test(npi)) throw fail(400, 'A payer ID, billing NPI, and enrollment type are required');
    if (enrollmentType === 'era' && req.body.acknowledgeEraRouting !== true) throw fail(400, 'Confirm ERA routing before starting ERA enrollment');
    const { practice } = profile;
    if (!/^\d{9}$/.test(String(practice.tax_id || '').replace(/\D/g, ''))) throw fail(409, 'Save the agency’s verified tax ID in Company Profile first');
    // Save intent first; never save the short-lived bearer URL.
    await clinicalPool.execute(`INSERT INTO claimmd_enrollments
      (agency_id, connection_id, billing_office_location_id, payer_id, enrollment_type, provider_npi, tax_id_hash, created_by_user_id)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?) ON DUPLICATE KEY UPDATE updated_at = CURRENT_TIMESTAMP`,
      [agencyId, connection.connectionId, profile.officeId, payerId, enrollmentType, npi, taxIdHash(practice.tax_id), req.user.id]);
    const result = await requestEnrollment({ agencyId, accountKey: connection.accountKey, payerId, enrollmentType, practice, npi, contact: `${req.user.first_name || ''} ${req.user.last_name || ''}`.trim(), contactEmail: req.user.email });
    const url = safeEnrollmentUrl(result);
    await clinicalPool.execute(`UPDATE claimmd_enrollments SET status = 'started'
      WHERE agency_id = ? AND connection_id = ? AND billing_office_location_id = ? AND payer_id = ? AND enrollment_type = ?
      AND provider_npi = ? AND tax_id_hash = ? AND status = 'requested'`,
      [agencyId, connection.connectionId, profile.officeId, payerId, enrollmentType, npi, taxIdHash(practice.tax_id)]);
    res.json({ url });
  } catch (e) { next(e); }
}

export async function listClaimMdEnrollments(req, res, next) {
  try {
    const agencyId = await agencyFor(req);
    const connection = await resolveClaimMdConnection(agencyId);
    const [items] = await clinicalPool.execute(`SELECT id, billing_office_location_id, payer_id, enrollment_type, provider_npi, status, last_event_at, updated_at
      FROM claimmd_enrollments WHERE agency_id = ? AND connection_id = ? ORDER BY updated_at DESC LIMIT 200`, [agencyId, connection.connectionId]);
    const catalog=await listPayerSetupRequests(agencyId,pool,{includeArchived:true});
    res.json({ items:items.map(item=>({...item,payer_name:catalog.find(payer=>payer.claimmd_payer_id===item.payer_id)?.directory_name || catalog.find(payer=>payer.claimmd_payer_id===item.payer_id)?.payer_name || null})) });
  } catch (e) { next(e); }
}

export async function listClaimMdOffices(req, res, next) {
  try {
    const agencyId = await agencyFor(req);
    res.json({ items: await listClaimMdBillingProfiles(agencyId) });
  } catch (e) { next(e); }
}

export async function claimDraft(req, res, next) {
  try {
    const agencyId = await agencyFor(req);
    const [[claim]] = await clinicalPool.execute(`SELECT id, agency_id, claim_number, metadata_json, parent_claim_id, payer_sequence, client_id, clinical_note_id, clinical_session_id, place_of_service, date_of_service, diagnosis_codes_json, billing_npi, rendering_npi, taxonomy_code, billing_revision, claim_lifecycle, claim_status, claimmd_submitted_at, claimmd_claim_id, claimmd_connection_id
      FROM clinical_claims WHERE id = ? AND agency_id = ? AND is_deleted = 0`, [req.params.claimId, agencyId]);
    if (!claim) throw fail(404, 'Claim not found');
    const [lines] = await clinicalPool.execute('SELECT id, procedure_code, units, modifiers_json, charge_cents, diagnosis_pointers, service_date FROM clinical_claim_lines WHERE clinical_claim_id = ? ORDER BY line_number', [claim.id]);
    let approvedClinicalVersion = null, approvedClinicalVersionError = null, approvedContext = null;
    if (claim.clinical_note_id) {
      const [[note]] = await clinicalPool.execute('SELECT * FROM clinical_notes WHERE id=? AND agency_id=? AND clinical_session_id=? AND client_id=? AND is_deleted=0', [claim.clinical_note_id, agencyId, claim.clinical_session_id, claim.client_id]);
      const [[session]] = await clinicalPool.execute('SELECT * FROM clinical_sessions WHERE id=? AND agency_id=? AND client_id=?', [claim.clinical_session_id, agencyId, claim.client_id]);
      if (note && session) {
        try {
          approvedClinicalVersion = await approvedClinicalClaimPlan({ note, session, agencyId, clientId: claim.client_id });
          if (!claim.rendering_npi && !previouslyTransmitted(claim)) approvedContext = await getApprovedClinicalContext({note,session});
        }
        catch (error) { if (error.status !== 409) throw error; approvedClinicalVersionError = error.message; }
      }
    }
    await attachClaimReferences([claim], clinicalPool);
    const billingOffices = await listClaimMdBillingProfiles(agencyId);
    let billingOfficeId = claimOfficeId(claim), billingOfficeError = null;
    if (!billingOfficeId) {
      try { billingOfficeId = (await resolveClaimMdBillingProfile(agencyId, claim.clinical_session_id, { required:false, requireComplete:false }))?.officeId || null; }
      catch(error) { if(error.status !== 409) throw error; billingOfficeError=error.message; }
    }
    let npiDefaults = {}, npiDefaultIssue = null;
    try { npiDefaults = await draftClaimNpiDefaults({agencyId,claim,billingOfficeId,...approvedContext}); }
    catch (error) { if (error.status!==409) throw error; npiDefaultIssue=error.message; }
    const feeSnapshots = claimMetadata(claim).feeScheduleSnapshot || [];
    const feeWarnings = [...new Set(lines.filter(line => {
      const evidence = feeSnapshots.find(item => item.serviceCode === line.procedure_code);
      return Number(line.charge_cents) === 0 && (!evidence || evidence.needsRate);
    }).map(line => `${line.procedure_code} has a saved $0 charge without a confirmed fee. Enter the charge for this claim. Fee schedule changes apply to new claims and do not reprice this saved claim.`))];
    delete claim.metadata_json;
    res.json({ claim, lines, feeWarnings, billingOffices, billingOfficeId, billingOfficeError, npiDefaults, npiDefaultIssue, approvedClinicalVersion, approvedClinicalVersionError, clinicalVersionChanged: !!approvedClinicalVersion && claimDiffersFromApprovedVersion(claim, lines, approvedClinicalVersion), previouslyTransmitted: previouslyTransmitted(claim) });
  } catch (e) { next(e); }
}

export async function listUndraftedNotes(req, res, next) {
  try {
    const agencyId = await agencyFor(req);
    const [notes] = await clinicalPool.execute(`SELECT n.id, n.client_id, n.clinical_session_id,
      COALESCE(JSON_UNQUOTE(JSON_EXTRACT(r.snapshot_json,'$.metadataJson.serviceCode')),n.service_code) AS service_code,
      n.provider_signed_at, h.effective_revision_id AS clinical_version_id
      FROM clinical_notes n JOIN clinical_sessions s ON s.id = n.clinical_session_id AND s.agency_id = n.agency_id
      JOIN clinical_note_revision_heads h ON h.clinical_note_id=n.id AND h.agency_id=n.agency_id
      JOIN clinical_note_revisions r ON r.id=h.effective_revision_id AND r.agency_id=n.agency_id
      WHERE n.agency_id = ? AND n.is_deleted = 0 AND n.provider_signed_at IS NOT NULL AND n.is_billable = 1
      AND h.pending_revision_id IS NULL
      AND s.encounter_status NOT IN ('no_show','cancelled','canceled','voided','rescheduled')
      AND (s.claim_blocked_reason IS NULL OR s.claim_blocked_reason = '')
      AND NOT EXISTS (SELECT 1 FROM clinical_claims c WHERE c.agency_id = n.agency_id AND c.clinical_session_id = n.clinical_session_id)
      ORDER BY n.provider_signed_at DESC LIMIT 200`, [agencyId]);
    res.json({ notes: await visibleClinicalWork(notes, { kind: 'note' }) });
  } catch (e) { next(e); }
}

export async function correctClaim(req, res, next) {
  let db;
  try {
    const agencyId = await agencyFor(req);
    const claimId = Number(req.params.claimId);
    if (req.body.action === 'reconcile_approved_version') {
      return res.json(await reconcileApprovedClinicalClaim({ agencyId, claimId, actorUserId: Number(req.user.id),
        revision: req.body.revision, expectedClinicalRevisionId: req.body.expectedClinicalRevisionId, expectedClinicalContentHash: req.body.expectedClinicalContentHash,
        reason: req.body.reason, attested: req.body.attested, lines: req.body.lines }));
    }
    const reason = String(req.body.reason || '').trim();
    const pos = String(req.body.placeOfService || '');
    const billingNpi = String(req.body.billingNpi || ''), renderingNpi = String(req.body.renderingNpi || ''), taxonomy = String(req.body.taxonomyCode || '');
    const lines = req.body.lines;
    if (!reason || reason.length > 1000 || !/^\d{2}$/.test(pos) || !/^\d{10}$/.test(billingNpi) || !/^\d{10}$/.test(renderingNpi) || (taxonomy && !/^[A-Z0-9]{10}$/.test(taxonomy))) throw fail(400, 'Provide valid billing identifiers, place of service, and a correction reason');
    if (!Array.isArray(lines) || !lines.length || lines.length > 50 || lines.some(l => !Number.isSafeInteger(l.id) || !Number.isSafeInteger(l.chargeCents) || l.chargeCents < 1 || l.chargeCents > 100000000 || !Array.isArray(l.modifiers) || l.modifiers.length > 4 || l.modifiers.some(m => !/^[A-Z0-9]{2}$/.test(m)))) throw fail(400, 'Review service-line charges and modifiers');
    db = await clinicalPool.getConnection();
    await db.beginTransaction();
    const [[claim]] = await db.execute('SELECT * FROM clinical_claims WHERE id = ? AND agency_id = ? AND is_deleted = 0 FOR UPDATE', [claimId, agencyId]);
    if (!claim) throw fail(404, 'Claim not found');
    if (!['draft', 'ready', 'rejected'].includes(claim.claim_lifecycle)) throw fail(409, 'This claim cannot be edited until its clearinghouse status is reconciled');
    if(previouslyTransmitted(claim))throw fail(409,'Preserve the original submitted claim. Use payer follow-up for corrections instead of editing its submitted fields.');
    if (Number(req.body.revision) !== claim.billing_revision) throw fail(409, 'Someone changed this claim. Reload before saving.');
    const priorOfficeId=claimOfficeId(claim);
    let selectedOfficeId=priorOfficeId;
    const savedMetadata=claimMetadata(claim);
    if (Object.hasOwn(req.body,'billingOfficeId')) {
      selectedOfficeId=Number(req.body.billingOfficeId);
      if(!Number.isSafeInteger(selectedOfficeId)||selectedOfficeId<1)throw fail(400,'Select a billing office for this agency.');
      const profile=await getClaimMdBillingProfile(agencyId,selectedOfficeId,{requireComplete:false});
      assertClaimBillingNpi(profile,billingNpi);
      savedMetadata.billingOfficeOverride={officeId:selectedOfficeId,actorUserId:Number(req.user.id),reason,recordedAt:new Date().toISOString()};
    }
    const [originalLines] = await db.execute('SELECT id, charge_cents, modifiers_json FROM clinical_claim_lines WHERE clinical_claim_id = ? FOR UPDATE', [claimId]);
    if (lines.length !== originalLines.length || new Set(lines.map(l => l.id)).size !== lines.length || lines.some(l => !originalLines.some(o => Number(o.id) === l.id))) throw fail(409, 'Service lines changed. Reload the claim.');
    let clinicalVersion = null;
    if (claim.clinical_note_id) {
      const [[originalNote]] = await db.execute('SELECT * FROM clinical_notes WHERE id=? AND agency_id=? FOR UPDATE',[claim.clinical_note_id,agencyId]);
      if (!originalNote) throw fail(409, 'The claim clinical note is unavailable.');
      const [[session]] = await db.execute('SELECT * FROM clinical_sessions WHERE id=? AND agency_id=?',[claim.clinical_session_id,agencyId]);
      const approved = await getApprovedClinicalContext({ note: originalNote, session }, db);
      const approvedPos = approved.note.metadata_json?.structuredChart?.placeOfService || approved.session.place_of_service;
      if (approvedPos && String(approvedPos) !== pos) throw fail(409, 'Propose a clinical amendment and obtain the author signature and required supervisor approval before changing this claim’s place of service.');
      clinicalVersion = clinicalVersionReference(approved.note);
    }
    for (const line of lines) await db.execute('UPDATE clinical_claim_lines SET charge_cents = ?, modifiers_json = ? WHERE id = ? AND clinical_claim_id = ?', [line.chargeCents, JSON.stringify(line.modifiers), line.id, claimId]);
    await db.execute(`UPDATE clinical_claims SET place_of_service = ?, billing_npi = ?, rendering_npi = ?, taxonomy_code = ?, amount_cents = ?, metadata_json = ?, billing_revision = billing_revision + 1 WHERE id = ? AND agency_id = ?`,
      [pos, billingNpi, renderingNpi, taxonomy || null, lines.reduce((sum, l) => sum + l.chargeCents, 0), JSON.stringify(savedMetadata), claimId, agencyId]);
    await recordClaimEvent({ agencyId, claimId, connectionId: claim.claimmd_connection_id || `agency:${agencyId}`, eventKey: `correction:${crypto.randomUUID()}`,
      eventType: 'correction', actorUserId: req.user.id, payload: { reason, clinicalVersion,
        before: { billingOfficeId:priorOfficeId, placeOfService: claim.place_of_service, billingNpi: claim.billing_npi, renderingNpi: claim.rendering_npi, taxonomyCode: claim.taxonomy_code, lines: originalLines },
        after: { billingOfficeId:selectedOfficeId, placeOfService: pos, billingNpi, renderingNpi, taxonomyCode: taxonomy, lines } } }, db);
    await db.commit();
    res.json({ ok: true, clinicalVersion, message: 'Billing fields corrected. Review the refreshed claim before submitting. Clinical corrections require a signed note amendment.' });
  } catch (e) { if (db) await db.rollback(); next(e); } finally { db?.release(); }
}

export async function prepareClaimResubmission(req,res,next) {
  try {
    const agencyId=await agencyFor(req),claimId=Number(req.params.claimId);
    if(!Number.isSafeInteger(claimId)||claimId<1)throw fail(400,'A valid claim is required.');
    const {createClaimResubmission}=await import('../services/claimResubmission.service.js');
    res.status(201).json(await createClaimResubmission({...req.body,agencyId,claimId,actorUserId:Number(req.user.id)}));
  }catch(error){next(error);}
}
