import { createHash } from 'node:crypto';
import pool from '../config/database.js';
import User from '../models/User.model.js';
import IntakeLink from '../models/IntakeLink.model.js';
import IntakeSubmission from '../models/IntakeSubmission.model.js';
import IntakeSubmissionDocument from '../models/IntakeSubmissionDocument.model.js';
import AgencySchoolIntakeMaster, { sanitizeSchoolMasterStepsAsync, resolveMasterDocumentIds } from '../models/AgencySchoolIntakeMaster.model.js';
import { agencyMatchSql } from './unfinishedDigitalForms.service.js';
import { matchesShowIf, mergeShowIfValues } from '../utils/intakeShowIf.js';
import { validateRequiredSharedSignatures, validateMultiChildSigning, validateSharedSigningCaptures, intakeChildRoster } from '../utils/multiChildIntake.js';
import { childAgeFlags, isCheckboxGroupField } from '../../../frontend/src/utils/intakeShowIf.js';

const staffRoles = new Set(['super_admin', 'admin', 'support', 'clinical_practice_assistant']);
export const canAcceptSchoolEnrollment = user => staffRoles.has(String(user?.role || '').toLowerCase());
export const positiveId = value => ['string', 'number'].includes(typeof value) && /^\d+$/.test(String(value ?? '')) && Number.isSafeInteger(Number(value)) && Number(value) > 0 ? Number(value) : null;
const json = value => typeof value === 'string' ? JSON.parse(value) : value || {};
const email = value => String(value || '').trim().toLowerCase();
const fail = (status, message) => Object.assign(new Error(message), { status });
export async function authorizeEnrollmentReview(user, agencyId) {
  if (!positiveId(user?.id) || !positiveId(agencyId) || !canAcceptSchoolEnrollment(user)) throw fail(403, 'Enrollment acceptance requires authorized agency staff.');
  if (user.role === 'super_admin') return;
  const agencies = await User.getAgencies(user.id);
  if (!agencies.some(a => Number(a.id) === Number(agencyId) && ![false, 0, '0'].includes(a.is_active) && !Number(a.is_archived))) {
    throw fail(403, 'You do not have access to this agency.');
  }
}

// This is a revision fingerprint, never a credential. It binds the review to
// the entire saved envelope, including signatures, contact and child roster.
export function savedEnrollmentRevision(submission) {
  return createHash('sha256').update(JSON.stringify({ id: submission.id, status: submission.status,
    hash: submission.intake_data_hash || null, data: submission.intake_data,
    email: submission.signer_email, consent: submission.consent_given_at,
    expires: submission.draft_expires_at, school: submission.school_organization_id })).digest('hex');
}
export function savedEnrollmentPayload(submission) {
  const data = structuredClone(json(submission.intake_data));
  const saved = data.progressSnapshot || {};
  // Use the canonical saved answers and exact captures; never copy sessionToken
  // into the staff request, return it to staff, or apply a new family signature.
  const responses = data.responses || saved.intakeResponses || {};
  const clients = (data.clients?.length ? data.clients : saved.clients || []).map(client => ({ ...client,
    fullName: client.fullName || [client.firstName, client.middleName, client.lastName].filter(Boolean).join(' ').trim() }));
  const guardian = data.guardian || saved.guardian || {};
  const intakeData = { ...data, clients, guardian, responses,
    smartSchoolRoi: data.smartSchoolRoi || saved.embeddedSmartSchoolRoi || responses.submission?.smartSchoolRoi || null,
    smartDisclosure: data.smartDisclosure || saved.embeddedSmartDisclosure || responses.submission?.smartDisclosure || null,
    packetSections: data.packetSections || saved.embeddedPacketSections || responses.submission?.packetSections || {} };
  if (!intakeData.multiClientSignatureConsent && clients.length > 1 && saved.multiClientPlan) {
    intakeData.multiClientSignatureConsent = { accepted: saved.multiClientPlan.consentAccepted === true,
      acceptedAt: saved.multiClientPlan.consentAcceptedAt || null, clientCount: clients.length, version: 1 };
  }
  // Remove credentials from the internal processing payload too. Original
  // evidence remains in the existing encrypted draft until finalization.
  if (intakeData.progressSnapshot) delete intakeData.progressSnapshot.sessionToken;
  delete intakeData.staffAcceptance;
  delete intakeData.deferredEnrollmentAnswers;
  return { submissionId: submission.id, organizationId: submission.school_organization_id,
    clients, guardian, intakeForSelf: data.intakeForSelf === true, intakeData };
}
function requiredQuestionProblems(link, data) {
  const issues = [];
  const responses = data.responses || {};
  const identities = intakeChildRoster(data);
  for (const step of link.intake_steps || []) {
    if (!['questions', 'clinical_questions'].includes(step.type)) continue;
    const fields = step.fields?.length ? step.fields : link.intake_fields || [];
    for (const field of fields) {
      if (!field.required || field.type === 'info' || !field.key) continue;
      const child = ['client', 'dependent', 'child'].includes(field.scope) || ['client', 'child'].includes(step.audience);
      const bags = child ? identities.map((_, index) => ({ ...(responses.clients?.[index] || {}),
        ...childAgeFlags(identities[index].dateOfBirth, responses.clients?.[index] || {}) }))
        : [step.audience === 'guardian' || field.scope === 'guardian' ? responses.guardian || {} : responses.submission || {}];
      bags.forEach((bag, index) => {
        const values = mergeShowIfValues(responses.submission, responses.guardian, bag);
        if (!matchesShowIf(step.showIf, values) || !matchesShowIf(field.showIf, values)) return;
        const value = bag[field.key];
        const blank = isCheckboxGroupField(field) ? !Array.isArray(value) || value.length === 0
          : field.type === 'checkbox' ? value !== true && value !== 'yes'
            : value === null || value === undefined || String(value).trim() === '';
        if (blank) issues.push(`${child ? `Child ${index + 1}: ` : ''}${field.label || field.key} is required.`);
      });
    }
  }
  return issues;
}
function waiverProblems(link, data, childCount) {
  if (data.intakeForSelf === true) return [];
  const step = (link.intake_steps || []).find(s => s.type === 'guardian_waiver');
  if (!step) return [];
  const keys = (Array.isArray(step.sectionKeys) && step.sectionKeys.length ? step.sectionKeys
    : ['pickup_authorization', 'walk_home_authorization', 'emergency_contacts', 'allergies_snacks', 'meal_preferences'])
    .filter(key => key !== 'esignature_consent');
  const rows = data.responses?.submission?.guardianWaiverIntake?.clients || [];
  const issues = [];
  const phoneValid = value => /^(?:1)?[0-9]{10}$/.test(String(value || '').replace(/\D/g, ''));
  for (let index = 0; index < childCount; index++) {
    for (const key of keys) {
      const section = rows[index]?.sections?.[key], payload = section?.payload || {};
      // Optional release choices retain their original declined/untouched state.
      if (key === 'pickup_authorization' && (payload.declinePickupAuthorization === true || !(payload.authorizedPickups || []).some(row => row.name || row.relationship || row.phone))) continue;
      if (key === 'walk_home_authorization' && payload.allowedToWalkHome !== true) continue;
      if (key === 'emergency_contacts' && payload.declineEmergencyContacts === true) continue;
      let incomplete = !section || String(section.signatureData || '').trim().length < 10
        || section.consentAcknowledged !== true || section.intentToSign !== true;
      if (key === 'emergency_contacts') incomplete ||= !(payload.contacts || []).some(row => row.name && phoneValid(row.phone))
        || (payload.contacts || []).some(row => (row.name || row.relationship || row.phone) && !phoneValid(row.phone));
      if (key === 'pickup_authorization') incomplete ||= (payload.authorizedPickups || []).some(row => (row.name || row.relationship || row.phone) && !phoneValid(row.phone));
      if (key === 'walk_home_authorization') incomplete ||= !String(payload.allowedWindow || '').trim() || payload.attestation !== true;
      if (key === 'allergies_snacks') incomplete ||= ['allergies', 'approvedSnacks', 'notes'].some(field => !String(payload[field] || '').trim());
      if (incomplete) issues.push(`Child ${index + 1}: complete the saved ${key.replaceAll('_', ' ')} waiver.`);
    }
  }
  return issues;
}
export function savedEnrollmentProblems(submission, link, payload, now = Date.now()) {
  const issues = [];
  const { intakeData: data, guardian, clients } = payload;
  if (link.scope_type !== 'school' || (link.form_type || 'intake') !== 'intake' || !Number(link.create_client)) {
    issues.push('Staff acceptance supports school enrollment packets. This form needs its normal completion workflow.');
  }
  if (link.master_channel && !['counseling', 'clinical', 'mental_health'].includes(link.master_channel)) issues.push('This school packet needs its program-specific completion workflow.');
  const supportedSteps = new Set(['questions', 'clinical_questions', 'school_roi', 'packet_informed_group_consent', 'packet_policy_services', 'packet_hipaa_notice', 'smart_disclosure', 'disclosure', 'guardian_waiver', 'insurance_info', 'communications', 'document', 'child_review']);
  if ((link.intake_steps || []).some(step => !supportedSteps.has(step.type) && step.required !== false)) issues.push('This packet contains a step that requires its original family completion workflow.');
  if (!positiveId(link.organization_id) || submission.school_organization_id && Number(submission.school_organization_id) !== Number(link.organization_id)
    || data.progressSnapshot?.organizationId && Number(data.progressSnapshot.organizationId) !== Number(link.organization_id)) issues.push('The saved enrollment school does not match the current school link. Staff identity review is required.');
  if (!Number(link.is_active)) issues.push('The school enrollment link is inactive.');
  if (submission.co_guardian_invite_id || submission.client_id || Number(json(link.custom_messages).clientUpdateRequestId) || data.portalEnrollment || Number(link.attach_client_id) || link.bound_client_id || data.clientUpdate) {
    issues.push('This enrollment is bound to an existing account or invitation and requires its original family workflow.');
  }
  if (!['started', 'consented'].includes(String(submission.status).toLowerCase()) || submission.submitted_at) issues.push('This enrollment is already submitted or requires processing review.');
  if (!submission.session_token) issues.push('The family ended this session or resume access is unavailable. Review with the family.');
  if (!submission.consent_given_at) issues.push('The original electronic-signature consent is missing.');
  if (submission.draft_expires_at && new Date(submission.draft_expires_at).getTime() <= now) issues.push('Resume access expired. Saved answers are retained; staff acceptance cannot renew consent.');
  if (!guardian.firstName || !guardian.lastName || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(guardian.email || '')) issues.push('The saved parent name and email are incomplete.');
  if (email(submission.signer_email) !== email(guardian.email)) issues.push('The saved parent email differs from the original signer. Family identity review is required.');
  const roster = intakeChildRoster(data);
  if (!clients.length || roster.length !== clients.length || roster.some(c => !c.fullName || !/^\d{4}-\d{2}-\d{2}$/.test(c.dateOfBirth) || !Number.isFinite(Date.parse(c.dateOfBirth)) || new Date(c.dateOfBirth).toISOString().slice(0, 10) !== c.dateOfBirth || Date.parse(c.dateOfBirth) > now)) issues.push('Every child needs a saved name and valid date of birth.');
  const normalizedName = value => String(value || '').trim().replace(/\s+/g, ' ').toLowerCase();
  clients.forEach((identity, index) => {
    const answer = data.responses?.clients?.[index] || {};
    const first = answer.child_legal_first || answer.client_first;
    const last = answer.child_legal_last || answer.client_last;
    const dob = answer.child_dob || answer.client_dob || answer.date_of_birth;
    if (first && identity.firstName && normalizedName(first) !== normalizedName(identity.firstName)
      || last && identity.lastName && normalizedName(last) !== normalizedName(identity.lastName)
      || dob && identity.dateOfBirth && String(dob).slice(0, 10) !== String(identity.dateOfBirth).slice(0, 10)) {
      issues.push(`Child ${index + 1}: the saved identity and questionnaire details conflict. Family identity review is required.`);
    }
  });
  for (const capture of [data.smartSchoolRoi, data.smartDisclosure, ...Object.values(data.packetSections || {})].filter(Boolean)) {
    const signedEmail = capture.signerEmail || capture.signer?.email;
    if (signedEmail && email(signedEmail) !== email(guardian.email)) issues.push('An agreement was signed with a different parent email. Family review is required.');
  }
  const signatureError = validateRequiredSharedSignatures(link.intake_steps, data)
    || validateMultiChildSigning({ intakeData: data, clients }) || validateSharedSigningCaptures(data);
  if (signatureError) issues.push(signatureError);
  issues.push(...requiredQuestionProblems(link, data), ...waiverProblems(link, data, roster.length));
  return [...new Set(issues)];
}

function savedPageLabel(link, id) {
  if (!id) return null;
  if (id === 'school_enrollment_review') return 'Final enrollment review';
  const sourceId = String(id).replace(/__c\d+$/, '');
  const step = (link.intake_steps || []).find(row => row.id === sourceId || row.type === sourceId);
  const label = step?.label || step?.title || ({ insurance_info: 'Insurance', communications: 'Communication choices', questions: 'Questions' })[step?.type];
  const child = String(id).match(/__c(\d+)$/);
  return label ? `${label}${child ? ` (child ${Number(child[1]) + 1})` : ''}` : 'Saved enrollment page';
}
export async function loadSavedSchoolEnrollmentReview({ agencyId, submissionId, validate }) {
  // Prove tenant scope using non-sensitive columns before decrypting answers.
  const [[scope]] = await pool.execute(`SELECT s.id, s.intake_link_id FROM intake_submissions s
    JOIN intake_links il ON il.id=s.intake_link_id WHERE s.id=? AND ${agencyMatchSql()} LIMIT 1`, [submissionId, agencyId]);
  if (!scope) throw fail(404, 'Enrollment not found in this agency.');
  const submission = await IntakeSubmission.findById(scope.id);
  let link = await IntakeLink.findById(scope.intake_link_id);
  if (!submission || !link || Number(submission.intake_link_id) !== Number(link.id)) throw fail(404, 'Enrollment not found.');
  const payload = savedEnrollmentPayload(submission);
  const locale = payload.intakeData.formLocale || payload.intakeData.smartSchoolRoi?.locale || payload.intakeData.smartDisclosure?.locale
    || Object.values(payload.intakeData.packetSections || {})[0]?.locale || link.language_code || 'en';
  if (link.scope_type === 'school' && (link.form_type || 'intake') === 'intake') {
    // A GET/review must not create or repair master configuration.
    const master = await AgencySchoolIntakeMaster.findByAgencyLanguage(agencyId, String(locale).startsWith('es') ? 'es' : 'en');
    if (!master) throw fail(409, 'The published school enrollment master is unavailable. Contact the release coordinator.');
    const steps = await sanitizeSchoolMasterStepsAsync(master.intake_steps, locale);
    link = { ...link, intake_steps: steps, intake_fields: master.intake_fields,
      allowed_document_template_ids: await resolveMasterDocumentIds(steps, agencyId),
      master_form_version: master.version, master_form_id: master.id, language_code: locale };
  }
  const problems = savedEnrollmentProblems(submission, link, payload);
  let followUp = {};
  if (!problems.length) {
    try { followUp = await validate({ link, submission, intakeData: structuredClone(payload.intakeData), agencyId,
      documents: await IntakeSubmissionDocument.listBySubmissionId(submission.id) }) || {}; }
    catch (error) {
      if (![400, 409, 410, 422].includes(Number(error.status || error.statusCode))) throw error;
      problems.push(error.message);
    }
  }
  const completed = String(submission.status).toLowerCase() === 'submitted' || !!submission.submitted_at;
  if (completed) followUp = json(submission.intake_data).staffAcceptance || {};
  const review = { submissionId: submission.id, ready: !problems.length, status: completed ? 'submitted' : problems.length ? 'needs_family_action' : 'ready',
    revision: savedEnrollmentRevision(submission), problems,
    parentName: [payload.guardian.firstName, payload.guardian.lastName].filter(Boolean).join(' '),
    email: payload.guardian.email || null, childNames: intakeChildRoster(payload.intakeData).map(c => c.fullName),
    lastSavedStep: payload.intakeData.progressSnapshot?.currentFlowStepId || null,
    lastSavedStepLabel: savedPageLabel(link, payload.intakeData.progressSnapshot?.currentFlowStepId),
    lastSavedAt: payload.intakeData.progressSnapshot?.savedAt || null,
    automaticEmailAllowed: followUp.automaticEmailAllowed !== false
      && payload.intakeData.responses?.submission?.communicationPreferences?.noAutomaticEmail !== true,
    insuranceFollowUp: followUp.insuranceDeferred === true,
    communicationsFollowUp: followUp.communicationsDeferred === true,
    explanation: 'Staff acceptance processes the existing family signatures. It does not sign for the parent or approve clinical services.' };
  return { submission, link, payload, review };
}

// Retain the draft answers inside the encrypted submission. Only active
// answers can create billing profiles or communication preferences.
export function deferSavedEnrollmentAnswers(data, { insuranceDeferred, communicationsDeferred }) {
  const keys = [
    ...(insuranceDeferred ? ['insuranceInfo', 'paymentInfo'] : []),
    ...(communicationsDeferred ? ['communicationPreferences'] : [])
  ];
  if (!keys.length) return;
  const saved = {};
  for (const [source, bag] of [['topLevel', data], ['legacy', data.submission], ['responses', data.responses?.submission],
    ['snapshot', data.progressSnapshot?.intakeResponses?.submission]]) {
    if (!bag || typeof bag !== 'object') continue;
    for (const key of keys) {
      if (!Object.hasOwn(bag, key)) continue;
      (saved[source] ||= {})[key] = bag[key];
      delete bag[key];
    }
  }
  if (Object.keys(saved).length) data.deferredEnrollmentAnswers = saved;
}
