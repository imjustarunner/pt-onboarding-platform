import { hireGroupSetupKey } from './hireGroupSetupAttempt.service.js';
import { loadHireFingerprintingGuide } from './hireFingerprintingGuide.service.js';
import { PREHIRE_OVERRIDE_PREFIX,applyPrehireStepOverrides } from '../utils/hirePrehireStepOverrides.js';
import { ONBOARDING_ACTION_PREFIX, applyOnboardingStepActions } from '../utils/hireOnboardingStepActions.js';
import {hireModeRequiresPortalPassword} from '../utils/hireAccountMode.js';
import { schoolAvailabilityStep, validateSchoolServiceAvailability } from '../utils/schoolServiceAvailability.js';
import { persistSchoolServiceAvailability } from './schoolServiceAvailability.service.js';
import {normalizeFocusAgeValues} from '../utils/providerFacetNormalization.js';
import { FACET_FIELD_ALIASES } from '../constants/clinicalFacetFields.js';
import pool from '../config/database.js';
import {hireContractOnboardingDefaults} from './hireContractOnboarding.service.js';
import { linkPrehireReceiptFile } from './hireJourney.service.js';
import { builtInHireDocument, denverFingerprintingStep } from '../../../frontend/src/navigation/hireDocuments.js';
import {createHash} from 'node:crypto';
import ProviderPublicProfile from '../models/ProviderPublicProfile.model.js';
import { getHireUserSetup, persistHireUserSetup } from './hireUserSetup.service.js';
import { getStaffCommunicationChoices, saveStaffCommunicationChoices } from './staffCommunicationChoices.service.js';
import { isStaffCommunicationRole } from '../utils/staffCommunicationChoices.js';
import { agreementsForUser, agreementPublic, isMentalHealthAgency } from './supervisionAgreement.service.js';
import { CLINICAL_PROFILE_FIELDS, needsClinicalProfile, clinicalProfileForm } from '../utils/hireClinicalProfile.js';
import { listClinicalFacetsForUser } from './providerClinicalFacets.service.js';
import { encryptGuardianIntake, decryptGuardianIntake } from './guardianIntakeEncryption.service.js';
import { BACKGROUND_PROFILE_FIELDS, PREEMPLOYMENT_FIELDS, composeWorkflow, jsonObject, summarizeSteps, validatePreemployment, onboardingPasswordReady } from '../utils/hirePortalWorkflow.js';

export async function portalPacket(userId, agencyId, db = pool) {
  const [[saved]] = await db.execute('SELECT config_json FROM hire_portal_packets WHERE user_id = ? AND agency_id = ?', [userId, agencyId]);
  const retained = saved ? jsonObject(saved.config_json) : null;
  const [[agency]] = await db.execute('SELECT prehire_settings FROM agencies WHERE id = ?', [agencyId]);
  const [[job]] = await db.execute(`SELECT jd.prehire_config_json FROM hiring_profiles hp
    JOIN hiring_job_descriptions jd ON jd.id = hp.job_description_id AND jd.agency_id = ? WHERE hp.candidate_user_id = ?`, [agencyId, userId]);
  const settings = jsonObject(agency?.prehire_settings);
  const { handbookUrl: legacyHandbook, ...packet } = retained || {};
  return { ...packet, documents: Array.isArray(packet.documents) ? packet.documents.filter(d => !builtInHireDocument(d)) : null,
    workflow: packet.workflow ? composeWorkflow(packet.workflow) : composeWorkflow(settings.portal_workflow, jsonObject(job?.prehire_config_json).workflow) };
}

export async function portalStepSubmissions(userId, { completionOnly = false, handbookMetadata = false, setupAgencyId = null } = {}) {
  const valueColumn = !completionOnly ? 'encrypted_value,' : `CASE WHEN step_key LIKE '${PREHIRE_OVERRIDE_PREFIX}%'${handbookMetadata ? ` OR step_key = 'handbook' OR step_key LIKE '${ONBOARDING_ACTION_PREFIX}%'` : ''} THEN encrypted_value END AS encrypted_value,`;
  const [rows] = await pool.execute(`SELECT phase, step_key, ${valueColumn} completed_at FROM hire_portal_submissions WHERE user_id = ?
    AND (step_key NOT LIKE 'group-email-setup-%' OR step_key = ?)`, [userId, setupAgencyId ? hireGroupSetupKey(setupAgencyId) : '']);
  return Object.fromEntries(rows.map((r) => [`${r.phase}:${r.step_key}`, { value: !completionOnly || r.step_key.startsWith(PREHIRE_OVERRIDE_PREFIX) || (handbookMetadata && r.encrypted_value && (r.step_key === 'handbook' || r.step_key.startsWith(ONBOARDING_ACTION_PREFIX))) ? JSON.parse(decryptGuardianIntake(jsonObject(r.encrypted_value))) : {}, completedAt: r.completed_at }]));
}

export function requiredSubmissionKeys(steps, hasWorkEmail = false) {
  const savedKinds = new Set(['school-availability', 'user-setup', 'staff-communications', 'clinical-profile', 'profile', 'headshot', 'handbook', 'work-email', 'upload', 'video', 'meeting', 'link', 'acknowledgement', 'fingerprinting']);
  return steps.filter((step) => !step.staffOverride && !step.staffDecision && step.required !== false && savedKinds.has(step.kind)
    && !(step.kind === 'work-email' && hasWorkEmail)).map((step) => step.key);
}

export async function assertPortalStepCompletion(userId, phase, keys, db = pool) {
  if (!keys.length) return;
  const [rows] = await db.execute('SELECT step_key FROM hire_portal_submissions WHERE user_id = ? AND phase = ? AND completed_at IS NOT NULL', [userId, phase]);
  const completed = new Set(rows.map((row) => row.step_key));
  if (keys.some((key) => !completed.has(key))) throw Object.assign(new Error('Complete all required steps before submitting.'), { status: 400 });
}

// Every write locks the same user row as phase completion. A concurrent submit cannot
// leave a closed package with a newly edited profile or a late resource acknowledgement.
export async function savePortalStep({ userId, agencyId, phase, key, value, complete = true, profile = false, file = null }) {
  let encrypted = JSON.stringify(encryptGuardianIntake(JSON.stringify(value)));
  const db = await pool.getConnection();
  const usernameEmail=key==='work-email' && complete ? String(value?.email || '').trim().toLowerCase() : null;
  const usernameLock=usernameEmail?`hire-username:${createHash('sha256').update(usernameEmail).digest('hex').slice(0,40)}`:null;
  let usernameLocked=false;
  try {
    if(usernameLock){const [[lock]]=await db.execute('SELECT GET_LOCK(?,5) AS acquired',[usernameLock]);usernameLocked=!!lock?.acquired;if(!usernameLocked)throw Object.assign(new Error('This username is being selected. Please try again.'),{status:409});}
    await db.beginTransaction();
    const [[user]] = await db.execute('SELECT status,work_email FROM users WHERE id = ? FOR UPDATE', [userId]);
    const [[journey]] = await db.execute('SELECT prehire_completed_at, onboarding_completed_at FROM hire_journeys WHERE user_id = ?', [userId]);
    const missingUsername=usernameEmail && !String(user?.work_email || '').trim() && !journey?.onboarding_completed_at
      && (phase==='pre_hire'?['PENDING_SETUP','PREHIRE_OPEN','PREHIRE_REVIEW'].includes(user?.status):user?.status==='ONBOARDING');
    const open = missingUsername || (phase === 'pre_hire' ? ['PENDING_SETUP', 'PREHIRE_OPEN'].includes(user?.status) && !journey?.prehire_completed_at
      : user?.status === 'ONBOARDING' && !journey?.onboarding_completed_at);
    if (!open) throw Object.assign(new Error('This package is closed. Contact People Operations to request a correction.'), { status: 409 });
    if (phase === 'pre_hire' && key === denverFingerprintingStep.id) {
      const packet = await portalPacket(userId, agencyId, db);
      if (!packet.workflow.resources.some(step => step.kind === 'fingerprinting')) {
        throw Object.assign(new Error('This fingerprinting step was removed from your package. Refresh your checklist.'), { status: 409 });
      }
      const [[completed]] = await db.execute(
        'SELECT completed_at FROM hire_portal_submissions WHERE user_id = ? AND phase = ? AND step_key = ?',
        [userId, phase, key]
      );
      if (completed?.completed_at) {
        await db.commit();
        return;
      }
    }
    if(usernameEmail) {
      const [[attempt]] = await db.execute(
        "SELECT step_key FROM hire_portal_submissions WHERE user_id=? AND phase='pre_hire' AND step_key=?",
        [userId, hireGroupSetupKey(agencyId)]
      );
      if (attempt) throw Object.assign(new Error('A Group setup is attached to this address. Refresh your checklist to continue.'), { status: 409 });
      if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(usernameEmail))throw Object.assign(new Error('Enter a valid work username.'),{status:400});
      if(user.work_email && user.work_email.toLowerCase()!==usernameEmail)throw Object.assign(new Error('The work username is already set. Contact People Operations to change it.'),{status:409});
      const [[other]]=await db.execute('SELECT id FROM users WHERE id<>? AND (LOWER(work_email)=? OR LOWER(email)=?) LIMIT 1',[userId,usernameEmail,usernameEmail]);
      if(other)throw Object.assign(new Error('That work username was just reserved. Choose another address.'),{status:409});
      // Reserve the chosen address only. SSO/Workspace provisioning, login email,
      // Group membership, passwords and activation are separate staff processes.
      await db.execute('UPDATE users SET work_email=? WHERE id=?',[usernameEmail,userId]);
    }
    if(phase==='onboarding' && key==='staff-communications'){
      const saved=await saveStaffCommunicationChoices({userId,agencyId,input:value,source:'onboarding',database:db});
      value={choices:saved.choices,accessRequests:saved.accessRequests,reviewedAt:saved.reviewedAt};
      encrypted=JSON.stringify(encryptGuardianIntake(JSON.stringify(value)));
    }
    if (phase === 'onboarding' && key === 'school-availability') {
      value = validateSchoolServiceAvailability(value);
      encrypted = JSON.stringify(encryptGuardianIntake(JSON.stringify(value)));
      if (complete) await persistSchoolServiceAvailability(db, userId, agencyId, value);
    }
    await db.execute(`INSERT INTO hire_portal_submissions (user_id, phase, step_key, encrypted_value, completed_at)
      VALUES (?, ?, ?, ?, ?) ON DUPLICATE KEY UPDATE encrypted_value = VALUES(encrypted_value), completed_at = VALUES(completed_at)`,
    [userId, phase, key, encrypted, complete ? new Date() : null]);
    if (phase === 'onboarding' && key === 'user-setup' && complete) await persistHireUserSetup(db, userId, agencyId, value);
    if (profile && complete) {
      await persistHireProfileFields(db, userId, agencyId, PREEMPLOYMENT_FIELDS, value);
      await db.execute(`UPDATE users SET personal_email = COALESCE(NULLIF(?, ''), personal_email), preferred_name = ?, personal_phone = ? WHERE id = ?`,
        [value.personal_email, value.preferred_name || null, value.cell_number || null, userId]);
    }
    if (phase === 'onboarding' && key === 'clinical-profile' && complete) {
      for (const field of CLINICAL_PROFILE_FIELDS) {
        const keys = [field.key, ...Object.keys(FACET_FIELD_ALIASES).filter(key => FACET_FIELD_ALIASES[key] === field.key)];
        const [[existing]] = await db.execute(`SELECT id FROM user_info_field_definitions WHERE field_key IN (${keys.map(() => '?').join(',')}) AND (agency_id = ? OR agency_id IS NULL)
          ORDER BY agency_id DESC, (field_key = ?) DESC, id ASC LIMIT 1`, [...keys, agencyId, field.key]);
        let id = existing?.id;
        if (!id) {
          const [insert] = await db.execute(`INSERT INTO user_info_field_definitions (field_key, field_label, field_type, options, agency_id, is_required, order_index)
            VALUES (?, ?, 'multi_select', ?, ?, 0, 0) ON DUPLICATE KEY UPDATE id = LAST_INSERT_ID(id)`,
          [field.key, `${field.label} — ${field.description}`, JSON.stringify(field.options), agencyId]);
          id = insert.insertId;
        }
        await db.execute(`INSERT INTO user_info_values (user_id, field_definition_id, value) VALUES (?, ?, ?)
          ON DUPLICATE KEY UPDATE value = VALUES(value)`, [userId, id, JSON.stringify(value.values[field.key])]);
      }
    }
    if(phase==='onboarding'&&key==='clinical-profile'&&complete&&value.clinicalFocus){
      await db.execute("INSERT INTO provider_public_profiles(user_id,public_details_json) VALUES(?,JSON_OBJECT('clinicalFocus',CAST(? AS JSON))) ON DUPLICATE KEY UPDATE public_details_json=JSON_SET(COALESCE(public_details_json,JSON_OBJECT()),'$.clinicalFocus',CAST(? AS JSON))",[userId,JSON.stringify(value.clinicalFocus),JSON.stringify(value.clinicalFocus)]);
    }
    if (file) {
      const [document] = await db.execute(`INSERT INTO user_admin_docs (user_id, title, doc_type, storage_path, original_name, mime_type, created_by_user_id, is_legal_hold)
        VALUES (?, ?, ?, ?, ?, ?, ?, 1)`, [userId, file.title, file.docType || 'prehire_upload', file.path, file.name, file.mime, userId]);
      if (phase === 'pre_hire' && complete) {
        await linkPrehireReceiptFile(db, { userId, agencyId, itemKey: `portal:${key}`, title: file.title, documentId: document.insertId });
      }
      if (key === 'headshot') {
        await db.execute('UPDATE users SET profile_photo_path = ? WHERE id = ?', [file.profilePath, userId]);
        await db.execute('UPDATE user_photos SET is_profile = 0 WHERE user_id = ?', [userId]);
        await db.execute("INSERT INTO user_photos (user_id, file_path, is_profile, source) VALUES (?, ?, 1, 'direct_upload')", [userId, file.profilePath]);
      }
    }
    await db.commit();
  } catch (e) { await db.rollback(); throw e; } finally {
    try { if(usernameLocked)await db.execute('SELECT RELEASE_LOCK(?)',[usernameLock]); } finally { db.release(); }
  }
}

export async function persistHireProfileFields(db, userId, agencyId, fields, values) {
  for (const field of fields) {
    if (!Object.hasOwn(values, field.key)) continue;
    const [[existing]] = await db.execute(`SELECT id FROM user_info_field_definitions WHERE field_key = ? AND (agency_id = ? OR agency_id IS NULL)
      ORDER BY agency_id DESC, id ASC LIMIT 1`, [field.key, agencyId]);
    let id = existing?.id;
    if (!id) {
      const [insert] = await db.execute(`INSERT INTO user_info_field_definitions (field_key, field_label, field_type, agency_id, is_required, order_index)
        VALUES (?, ?, ?, ?, 0, 0) ON DUPLICATE KEY UPDATE id = LAST_INSERT_ID(id)`, [field.key, field.label, field.type === 'credentials' ? 'text' : field.type, agencyId]);
      id = insert.insertId;
    }
    await db.execute(`INSERT INTO user_info_values (user_id, field_definition_id, value) VALUES (?, ?, ?)
      ON DUPLICATE KEY UPDATE value = VALUES(value)`, [userId, id, values[field.key]]);
  }
}

export async function agreementCredentialForHire(userId, agencyId, fallback = '', db = pool) {
  const [[record]] = await db.execute(`SELECT g.token_values_json FROM contract_generations g JOIN tasks t ON t.id = g.task_id
    WHERE g.candidate_user_id = ? AND g.agency_id = ? AND t.status NOT IN ('overridden', 'deleted', 'archived') ORDER BY g.id DESC LIMIT 1`, [userId, agencyId]);
  const tokens = jsonObject(record?.token_values_json);
  return String(tokens.CREDENTIAL || tokens.CREDENTIALS || fallback || '').trim();
}

export function uniquePortalTasks(tasks = []) {
  const unique = new Map();
  for (const task of tasks || []) {
    // The portal collects this authorization once in its dedicated secure form.
    if (/^(?:Hiring:\s*)?Authorization for Background Check$/i.test(String(task.title || '').trim())) continue;
    const key = `${task.taskType}:${task.metadata?.contractGeneration ? 'contract' : 'template'}:${task.referenceId || task.id}`;
    const previous = unique.get(key);
    if (!previous || (task.status === 'completed' && previous.status !== 'completed')) unique.set(key, { ...task, isRequired: !!task.isRequired || !!previous?.isRequired });
    else if (task.isRequired) previous.isRequired = true;
  }
  return [...unique.values()];
}

export async function onboardingContactForAgency(agencyId) {
  // Preserve ITSCO's designated contact while using the actual staff profile photo.
  if (Number(agencyId) !== 2) return null;
  const email = 'Aunya@ITSCO.health';
  const [[contact]] = await pool.execute(`SELECT u.id, u.first_name, u.last_name, u.profile_photo_path
    FROM users u JOIN user_agencies ua ON ua.user_id = u.id
    WHERE ua.agency_id = ? AND u.is_active = TRUE
      AND (u.is_archived = FALSE OR u.is_archived IS NULL)
      AND (LOWER(TRIM(u.work_email)) = LOWER(?) OR LOWER(TRIM(u.email)) = LOWER(?))
    ORDER BY u.id LIMIT 1`, [agencyId, email, email]);
  return { id: contact?.id || null, name: contact ? `${contact.first_name || ''} ${contact.last_name || ''}`.trim() : 'Aunya Albinana',
    email, title: 'Clinical Practice Assistant', photoPath: contact?.profile_photo_path || null };
}

export async function buildPortalWorkflow({ user, agencyId, tasks, prehireTasks, extras, backgroundCheck, hireAccountMode, journey, progressOnly = false, staffChecklist = false, previewPacket = null }) {
  const packet = previewPacket || await portalPacket(user.id, agencyId);
  const config = packet.workflow || {};
  const submissions = previewPacket ? {} : await portalStepSubmissions(user.id, { completionOnly: progressOnly, handbookMetadata: user.status === 'ONBOARDING', setupAgencyId: agencyId });
  const stored = (phase, key) => submissions[`${phase}:${key}`];
  const prehireClosed = !!journey.prehireCompletedAt || ['PREHIRE_REVIEW', 'ONBOARDING'].includes(user.status);
  const onboardingClosed = !!journey.onboardingCompletedAt;
  const steps = { pre_hire: [], onboarding: [] };
  const add = (phase, step) => steps[phase].push({ required: true, ...step });
  const pTasks = uniquePortalTasks(user.status === 'ONBOARDING' ? prehireTasks : tasks).filter(t => !['background', 'handbook', 'job-description'].includes(builtInHireDocument(t)));
  const contract = (pTasks || []).filter((t) => t.metadata?.contractGeneration || t.metadata?.employmentContract || t.metadata?.autoFromSendPreHire);
  add('pre_hire', { key: 'background', kind: 'background', title: 'Background check authorization', complete: !!backgroundCheck.signed });
  if (!prehireClosed || stored('pre_hire', 'profile')) add('pre_hire', { key: 'profile', kind: 'profile', title: 'Pre-employment information', complete: !!stored('pre_hire', 'profile')?.completedAt });
  add('pre_hire', { key: 'job-description', kind: 'job-description', title: 'Your job description', complete: !!extras.jdAcknowledged });
  for (const task of contract) add('pre_hire', { key: `task-${task.id}`, kind: 'task', title: task.title, task, complete: task.status === 'completed' });
  if (!contract.length) add('pre_hire', { key: 'agreement', kind: 'unavailable', title: 'Employment agreement', complete: false, instructions: 'People Operations needs to prepare your employment agreement.' });
  const attempt = stored('pre_hire', hireGroupSetupKey(agencyId));
  const groupEmailSetup = attempt ? { pending: !attempt.completedAt, email: attempt.value?.email } : null;
  const usernameComplete = !!user.work_email && !groupEmailSetup?.pending
    && (hireAccountMode !== 'group_password' || [true, 1, '1'].includes(user.login_is_group_email));
  add('pre_hire', { key: 'work-email', kind: 'work-email', title: 'Choose your work username', complete: usernameComplete });
  // Retain the setup step for hires already in onboarding without a username;
  // new hires choose it before People Operations starts that phase.
  if(user.status==='ONBOARDING' && !usernameComplete)add('onboarding',{key:'work-email',kind:'work-email',title:'Choose your work username',complete:false});
  if (!prehireClosed || stored('pre_hire', 'headshot')) add('pre_hire', { key: 'headshot', kind: 'headshot', title: 'Your professional headshot', complete: !!stored('pre_hire', 'headshot')?.completedAt });
  // Pre-hire handbook access lives in the reference navigation, outside steps.
  for (const doc of extras.prehireDocs || []) {
    // Template-backed documents already have a signing task; do not ask twice.
    if (doc.kind === 'acknowledgement' || builtInHireDocument(doc)) continue;
    if (doc.templateId && (pTasks || []).some((t) => Number(t.referenceId) === Number(doc.templateId))) continue;
    add('pre_hire', { key: `doc-${doc.id}`, kind: 'document', title: doc.title, doc, required: doc.kind !== 'reference' && doc.kind !== 'print_only', complete: !!doc.signed });
  }
  for (const task of pTasks || []) if (!contract.includes(task)) add('pre_hire', { key: `task-${task.id}`, kind: 'task', title: task.title, task, required: !!task.isRequired, complete: task.status === 'completed' });
  if (user.status === 'ONBOARDING') {
    const contractDefaults = await hireContractOnboardingDefaults(user.id,agencyId,packet);
    const agreements = await agreementsForUser(user.id, agencyId);
    if(contractDefaults?.supervisionRequired && await isMentalHealthAgency(agencyId) && !agreements.some(a=>Number(a.supervisee_user_id)===Number(user.id)))add('onboarding',{key:'supervision-assignment',kind:'supervision-assignment',title:'Confirm your clinical supervisor',complete:false,instructions:'Your employment agreement requires clinical supervision. People Operations must confirm your assigned supervisor before the supervision agreement can be signed.'});
    for (const row of agreements.filter(a => Number(a.supervisee_user_id) === Number(user.id))) {
      const agreement = agreementPublic(row,user.id);
      add('onboarding', {key:`supervision-agreement-${row.id}`,kind:'supervision-agreement',title:`Supervision agreement · ${agreement.document.parties[0].name}`,agreement,complete:agreement.complete,submissionComplete:!row.revoked_at && !!agreement.superviseeSignedAt});
    }
  }
  if (onboardingClosed && stored('onboarding', 'clinical-profile')) {
    const saved = stored('onboarding', 'clinical-profile');
    const form = clinicalProfileForm(await listClinicalFacetsForUser(user.id, { agencyId }));
    const publicProfile=await ProviderPublicProfile.getForProvider({providerUserId:user.id,agencyId});
    add('onboarding', { key: 'clinical-profile', kind: 'clinical-profile', title: 'Your clinical profile',
      instructions: 'Deselect areas you do not serve and highlight up to three in each category.',
      clinicalFocus:normalizeFocusAgeValues(saved?.value?.clinicalFocus||publicProfile?.details?.clinicalFocus)||null,
      complete: !!saved?.completedAt, ...form, values: saved?.value?.values || form.values });
  }
  if (user.status === 'ONBOARDING' && (!onboardingClosed || stored('onboarding', 'user-setup'))) {
    const saved = stored('onboarding', 'user-setup');
    const setup = await getHireUserSetup(user, agencyId, { spanishProvider: config.spanishProvider, serviceProfiles: packet.onboardingServiceProfiles });
    add('onboarding', {key:'user-setup',kind:'user-setup',title:'Your user setup',...setup,
      values:saved?.value || setup.values,complete:!!saved?.completedAt});
  }
  if (user.status === 'ONBOARDING') {
    const schoolStep = schoolAvailabilityStep(user, stored('onboarding', 'school-availability'), onboardingClosed);
    if (schoolStep) add('onboarding', schoolStep);
  }
  if (user.status === 'ONBOARDING' && isStaffCommunicationRole(user.role) && (!onboardingClosed || stored('onboarding','staff-communications'))) {
    const choices = await getStaffCommunicationChoices({userId:user.id,agencyId});
    add('onboarding',{key:'staff-communications',kind:'staff-communications',title:'Your texting choices and enrollments',
      communicationChoices:choices,complete:!!stored('onboarding','staff-communications')?.completedAt && !choices.needsReview});
  }
  for (const task of uniquePortalTasks(user.status === 'ONBOARDING' ? tasks : []).filter(t => builtInHireDocument(t) !== 'handbook')) add('onboarding', { key: `task-${task.id}`, kind: 'task', title: task.title, task, required: !!task.isRequired, complete: task.status === 'completed' });
  if (packet.standardOnboardingDocumentIds?.length) {
    const order = new Map(packet.standardOnboardingDocumentIds.map((id, index) => [Number(id), index]));
    const standard = step => step.task?.taskType === 'document' && order.has(Number(step.task.referenceId));
    const documents = steps.onboarding.filter(standard).sort((a, b) => order.get(Number(a.task.referenceId)) - order.get(Number(b.task.referenceId)));
    steps.onboarding = [...documents, ...steps.onboarding.filter(step => !standard(step))];
  }
  if (user.status === 'ONBOARDING') {
    const { onboardingGuideSteps } = await import('./companyDocumentLearning.service.js');
    for (const step of await onboardingGuideSteps(user, agencyId, pool, { closed: onboardingClosed })) add('onboarding', step);
  }
  const handbookSubmission = stored('onboarding', 'handbook');
  const handbookComplete = !!handbookSubmission?.completedAt && (onboardingClosed || Number(handbookSubmission.value?.handbookVersionId) > 0);
  add('onboarding', { key: 'handbook', kind: 'handbook', title: 'Review the workplace handbook', instructions: 'Review the in-app handbook and the policies that apply to your role, then sign your acknowledgment of the published edition. Use search or Ask the handbook for help finding a policy.', complete: handbookComplete, submission: handbookComplete ? handbookSubmission.value : null });
  for (const resource of config.resources || []) {
    if (resource.kind === 'document') {
      const assigned = (resource.phase === 'pre_hire' ? pTasks : tasks).find((t) => t.taskType === 'document' && Number(t.referenceId) === Number(resource.templateId));
      if (!assigned) add(resource.phase, { key: resource.id, kind: 'unavailable', title: resource.title, required: resource.required, complete: false, instructions: 'People Operations needs to assign this document.' });
      continue;
    }
    const saved = stored(resource.phase, resource.id);
    if (resource.kind === 'fingerprinting') {
      const guide = progressOnly ? null : saved?.completedAt
        ? { html: saved.value?.guideHtml, revision: saved.value?.guideRevision }
        : await loadHireFingerprintingGuide(agencyId);
      add(resource.phase, { ...resource, key: resource.id, complete: !!saved?.completedAt, guide });
      continue;
    }
    add(resource.phase, { ...resource, key: resource.id, complete: !!saved?.completedAt, submission: saved?.value || null });
  }
  add('onboarding', { key: 'account', kind: 'account', title: 'Accounts & access', required: hireModeRequiresPortalPassword(hireAccountMode), complete: [true, 1, '1'].includes(user.sso_password_override)&&(hireAccountMode!=='app_only'||!!user.password_hash), instructions: 'Review all your assigned login details here. After activation, find them in My Dashboard → My Account → Accounts & access.' });
  for (const phase of ['pre_hire', 'onboarding']) {
    add(phase, { key: 'review', kind: 'review', title: 'Final review', required: false, complete: phase === 'pre_hire' ? prehireClosed : onboardingClosed });
  }
  steps.pre_hire=applyPrehireStepOverrides(steps.pre_hire,submissions);
  steps.onboarding=applyOnboardingStepActions(steps.onboarding,submissions);
  if (previewPacket) return {
    config, steps, assignedOffice: user.work_location || '', supervisor: { name: config.supervisorName || '' },
    progress: { pre_hire: summarizeSteps(steps.pre_hire) },
    agreementCredential: user.credential || '',
    profile: { provider_credential: user.credential || '', full_legal_name: [user.first_name, user.last_name].filter(Boolean).join(' '), personal_email: user.personal_email || user.email },
    profileFields: PREEMPLOYMENT_FIELDS
  };
  if (progressOnly) return { ...(staffChecklist ? { steps } : {}), progress: { pre_hire: summarizeSteps(steps.pre_hire), onboarding: summarizeSteps(steps.onboarding) } };
  const profileKeys = [...new Set([...PREEMPLOYMENT_FIELDS, ...BACKGROUND_PROFILE_FIELDS].map(field => field.key))];
  const agreementCredential = await agreementCredentialForHire(user.id, agencyId, user.credential);
  const [info] = await pool.execute(`SELECT d.field_key, v.value FROM user_info_values v
    JOIN user_info_field_definitions d ON d.id = v.field_definition_id
    WHERE v.user_id = ? AND (d.agency_id = ? OR d.agency_id IS NULL)
      AND d.field_key IN (${profileKeys.map(() => '?').join(',')}) ORDER BY d.agency_id ASC`, [user.id, agencyId, ...profileKeys]);
  const savedInfo = Object.fromEntries(info.map(row => [row.field_key, row.value]));
  let background = {};
  if (backgroundCheck.signed) {
    const { decryptBackgroundCheckAuthorization } = await import('./backgroundCheckAuthorization.service.js');
    const payload = await decryptBackgroundCheckAuthorization(user.id, agencyId);
    // Only reusable profile fields leave the encrypted authorization; never SSN, DL or signature.
    background = { full_legal_name: payload?.legalName, date_of_birth: payload?.dateOfBirth,
      mailing_address: payload?.currentAddress, previous_addresses: payload?.previousAddresses,
      prior_names: payload?.otherNames || payload?.aliases };
  }
  const savedProfile = stored('pre_hire', 'profile')?.value || {};
  const profile = { personal_email: user.personal_email || user.email || '',
    full_legal_name: `${user.first_name || ''} ${user.last_name || ''}`.trim(),
    preferred_name: user.preferred_name || '', cell_number: user.personal_phone || '', provider_credential: agreementCredential,
    ...savedInfo, ...savedProfile, ...Object.fromEntries(Object.entries(background).filter(([key,value]) => value && !Object.hasOwn(savedProfile, key))),
    provider_credential: savedProfile.provider_credential ?? (agreementCredential || savedInfo.provider_credential || '') };
  const [[resume]] = await pool.execute(`SELECT id, original_name FROM user_admin_docs
    WHERE user_id = ? AND doc_type = 'resume' ORDER BY id DESC LIMIT 1`, [user.id]);
  const [[supervisor]] = await pool.execute(`SELECT u.id, u.first_name, u.last_name, u.profile_photo_path FROM supervisor_assignments sa JOIN users u ON u.id = sa.supervisor_id
    WHERE sa.supervisee_id = ? AND sa.agency_id = ? ORDER BY sa.is_primary DESC, sa.id ASC LIMIT 1`, [user.id, agencyId]);
  const onboardingContact = await onboardingContactForAgency(agencyId);
  return { onboardingContact, config, groupEmailSetup, assignedOffice: user.work_location || '', steps, progress: { pre_hire: summarizeSteps(steps.pre_hire), onboarding: summarizeSteps(steps.onboarding) },
    profile, agreementCredential,
    homeAddress: { street: user.home_street_address, line2: user.home_address_line2, city: user.home_city, state: user.home_state, postalCode: user.home_postal_code },
    profileFields: PREEMPLOYMENT_FIELDS, headshot: stored('pre_hire', 'headshot')?.value ? { uploaded: true, version: stored('pre_hire', 'headshot').completedAt } : null,
    resume: resume ? { uploaded: true, name: resume.original_name, documentId: resume.id } : stored('pre_hire', 'resume')?.value ? { uploaded: true, name: stored('pre_hire', 'resume').value.name } : null,
    preferredWorkEmail: stored('pre_hire', 'work-email')?.value?.email || stored('onboarding', 'work-email')?.value?.email || '',
    supervisor: supervisor ? { id: supervisor.id, name: `${supervisor.first_name} ${supervisor.last_name}`, photoPath: supervisor.profile_photo_path || null } : { name: config.supervisorName || '' } };
}

export { validatePreemployment };

/** Enforce the same persisted checklist used by the portal, not a client flag. */
export async function assertOnboardingPasswordReady(userId, agencyId, hireAccountMode = 'group_password') {
  const User = (await import('../models/User.model.js')).default;
  const { getJourney, journeyTasks } = await import('./hireJourney.service.js');
  const user = await User.findById(userId);
  if (!user || user.status !== 'ONBOARDING' || !agencyId) throw Object.assign(new Error('Onboarding is not open for password setup.'), { code: 'ONBOARDING_INCOMPLETE', status: 409 });
  const journey = await getJourney(userId) || {};
  const tasks = await journeyTasks(userId, user?.status);
  const workflow = await buildPortalWorkflow({ user, agencyId,
    tasks: tasks.filter(t => t.phase === 'onboarding'), prehireTasks: tasks.filter(t => t.phase === 'pre_hire'),
    extras: {}, backgroundCheck: {}, hireAccountMode, journey });
  if (workflow.groupEmailSetup?.pending || !onboardingPasswordReady(user, workflow, journey)) throw Object.assign(
    new Error('Complete every required onboarding step before setting your password.'),
    { code: 'ONBOARDING_INCOMPLETE', status: 409 }
  );
}
