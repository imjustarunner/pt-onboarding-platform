import { assertHireFingerprintingAvailable, fingerprintingDefaultInstructions, loadHireFingerprintingGuide } from './hireFingerprintingGuide.service.js';
import { getAppliedJobHireDefaults, resolveOnboardingDefaults } from './hireJobDefaults.service.js';
import { createHash } from 'node:crypto';
import pool from '../config/database.js';
import {hireContractOnboardingDefaults} from './hireContractOnboarding.service.js';
import { agreementCredentialForHire, portalPacket } from './hirePortalWorkflow.service.js';
import { decryptGuardianIntake } from './guardianIntakeEncryption.service.js';
import { composeWorkflow, sanitizeWorkflow, jsonObject } from '../utils/hirePortalWorkflow.js';
import { taskPhase, listPrehireReceiptFiles } from './hireJourney.service.js';
import { isEmploymentContract } from '../utils/contractSignatureFields.js';
import { assignPackageToUser } from './packageAssignment.service.js';
import { onboardingStandardDocuments } from './onboardingStandardDocuments.service.js';
import { needsClinicalProfile } from '../utils/hireClinicalProfile.js';
import { supportsHireServiceProfiles } from '../utils/hireOnboardingProfiles.js';
import { assertHireFormReady } from '../utils/hireDocumentFields.js';

const fail = (message, status = 400) => { throw Object.assign(new Error(message), { status }); };
const packetKey = phase => phase === 'pre_hire' ? 'prehirePackageId' : 'onboardingPackageId';
const canonical = value => Array.isArray(value) ? value.map(canonical) : value && typeof value === 'object' ? Object.fromEntries(Object.keys(value).sort().map(key => [key, canonical(value[key])])) : value;
const revisionOf = packet => createHash('sha256').update(JSON.stringify(canonical(packet))).digest('hex');
export function packageClosed(phase, user, journey = {}) {
  return phase === 'pre_hire'
    ? !!journey.prehire_completed_at || !['PENDING_SETUP', 'PREHIRE_OPEN'].includes(user.status)
    : !!journey.onboarding_completed_at || !['PROSPECTIVE','PENDING_SETUP', 'PREHIRE_OPEN', 'PREHIRE_REVIEW', 'ONBOARDING'].includes(user.status);
}
async function context(userId, agencyId, db, lock = false) {
  const [[user]] = await db.execute(`SELECT id, first_name, last_name, personal_email, email, work_email, status, role, sees_clients, has_provider_access FROM users WHERE id = ?${lock ? ' FOR UPDATE' : ''}`, [userId]);
  const [[membership]] = await db.execute('SELECT user_id FROM user_agencies WHERE user_id = ? AND agency_id = ? AND COALESCE(is_active, 1) = 1', [userId, agencyId]);
  if (!user || !membership) fail('Person not found in this organization.', 404);
  const [[journey]] = await db.execute('SELECT prehire_completed_at, onboarding_started_at, onboarding_completed_at FROM hire_journeys WHERE user_id = ? AND agency_id = ?', [userId, agencyId]);
  const [[owner]] = await db.execute('SELECT agency_id FROM hire_portal_packets WHERE user_id = ?', [userId]);
  if (owner && Number(owner.agency_id) !== agencyId) fail('The hire package belongs to another organization.', 403);
  const packet = await portalPacket(userId, agencyId, db);
  const [[agency]] = await db.execute('SELECT prehire_settings, id, name, slug, feature_flags FROM agencies WHERE id = ?', [agencyId]);
  const settings = jsonObject(agency?.prehire_settings);
  const [[profile]] = await db.execute('SELECT applied_role FROM hiring_profiles WHERE candidate_user_id = ? LIMIT 1', [userId]);
  const mapping = (settings.role_package_mappings || []).find(m => String(m.role || '').toLowerCase() === String(profile?.applied_role || '').toLowerCase());
  const preparing = !journey?.onboarding_started_at && user.status !== 'ONBOARDING' && user.status !== 'ACTIVE_EMPLOYEE';
  const job = preparing ? await getAppliedJobHireDefaults(userId, agencyId, db) : {};
  const defaults = resolveOnboardingDefaults({ settings, job, packet });
  const workflow = preparing ? defaults.workflow : sanitizeWorkflow(packet.workflow);
  // Defaults for the future phase must not change the retained pre-hire configuration.
  workflow.resources = [...(packet.workflow?.resources || []).filter(r => r.phase === 'pre_hire'), ...workflow.resources.filter(r => r.phase === 'onboarding')];
  return { user: { ...user, applied_role: profile?.applied_role }, journey: journey || {}, packet, workflow, preparing, training: defaults.training, settings, agency, fingerprintingInstructions: fingerprintingDefaultInstructions(settings),
    suggestedOnboardingPackageId: defaults.packageId || mapping?.packageId || settings.default_onboarding_package_id || null };
}
export async function getHirePackageWorkspace(userId, agencyId, db = pool) {
  const ctx = await context(userId, agencyId, db);
  const [tasks] = await db.execute(`SELECT id, title, task_type, document_action_type, reference_id, metadata, status, completed_at,
    EXISTS(SELECT 1 FROM signed_documents s WHERE s.task_id = tasks.id AND s.user_id = tasks.assigned_to_user_id AND s.signed_pdf_path IS NOT NULL) AS signed
    FROM tasks
    WHERE assigned_to_user_id = ? AND assigned_to_agency_id = ? AND task_type IN ('document','training','intake_form','custom')
    AND (task_type <> 'custom' OR JSON_EXTRACT(metadata, '$.checklistItemId') IS NOT NULL)
    AND (document_action_type IS NULL OR document_action_type <> 'countersignature')
    AND status NOT IN ('deleted','archived','overridden') ORDER BY created_at, id`, [userId, agencyId]);
  const [removedTraining] = ctx.user.status === 'ONBOARDING' ? await db.execute(`SELECT a.id, t.title, a.created_at AS removedAt,
    JSON_UNQUOTE(JSON_EXTRACT(a.metadata,'$.priorStatus')) AS priorStatus,
    JSON_UNQUOTE(JSON_EXTRACT(a.metadata,'$.reason')) AS reason, CONCAT_WS(' ',u.first_name,u.last_name) AS removedBy
    FROM task_audit_log a JOIN tasks t ON t.id=a.task_id LEFT JOIN users u ON u.id=a.actor_user_id
    WHERE t.assigned_to_user_id=? AND t.assigned_to_agency_id=? AND a.target_user_id=t.assigned_to_user_id
      AND a.action_type='overridden' AND JSON_UNQUOTE(JSON_EXTRACT(a.metadata,'$.source'))='hire_training_removed'
    ORDER BY a.id DESC`, [userId,agencyId]) : [[]];
  const [submissions] = await db.execute('SELECT phase, step_key FROM hire_portal_submissions WHERE user_id = ? AND completed_at IS NOT NULL', [userId]);
  const prehireFiles = await listPrehireReceiptFiles(userId, agencyId, db);
  const [staffEvidenceRows] = await db.execute(
    `SELECT id, title, doc_type, note_text, original_name FROM user_admin_docs
     WHERE user_id = ? AND doc_type IN ('employment_contract', 'onboarding_step_evidence')
       AND storage_path IS NOT NULL AND COALESCE(is_deleted, 0) = 0 ORDER BY id DESC`,
    [userId]
  );
  const staffEvidenceFiles = (staffEvidenceRows || [])
    .filter((row) => {
      try {
        return Number(JSON.parse(row.note_text || '{}')?.agencyId) === Number(agencyId);
      } catch {
        return false;
      }
    })
    .map((row) => ({
      id: row.id,
      title: row.title || row.original_name || 'Staff evidence',
      phase: row.doc_type === 'employment_contract' ? 'pre_hire' : 'onboarding',
      kind: row.doc_type === 'employment_contract' ? 'agreement_evidence' : 'onboarding_evidence'
    }));
  const workflowFiles = ctx.journey.onboarding_completed_at || ctx.journey.prehire_completed_at
    ? await submittedWorkflowFiles(userId, agencyId, null, db) : [];
  let credentialReview = null;
  if (submissions.some(item => item.phase === 'pre_hire' && item.step_key === 'profile')) {
    const [[submitted]] = await db.execute(`SELECT encrypted_value FROM hire_portal_submissions
      WHERE user_id = ? AND phase = 'pre_hire' AND step_key = 'profile' AND completed_at IS NOT NULL`, [userId]);
    if (submitted?.encrypted_value) {
      const profile = jsonObject(decryptGuardianIntake(jsonObject(submitted.encrypted_value)));
      const agreement = await agreementCredentialForHire(userId, agencyId, '', db);
      if (Object.hasOwn(profile, 'provider_credential')) credentialReview = { agreement, confirmed: profile.provider_credential };
    }
  }
  const fingerprintingAvailable = !packageClosed('pre_hire', ctx.user, ctx.journey) && !!await loadHireFingerprintingGuide(agencyId, db);
  let standardDocuments = [], standardDocumentsError = '';
  if (ctx.preparing) {
    try { standardDocuments = await onboardingStandardDocuments(agencyId, ctx.settings.standard_onboarding_document_ids, db); }
    catch (error) { if (error.status !== 400) throw error; standardDocumentsError = error.message; }
  }
  const contractDefaults = await hireContractOnboardingDefaults(userId,agencyId,ctx.packet,db);
  const serviceProfiles = supportsHireServiceProfiles(ctx.agency);
  let profileExperience = null;
  if (serviceProfiles && submissions.some(item => item.phase === 'onboarding' && item.step_key === 'user-setup')) {
    const [[submitted]] = await db.execute(`SELECT encrypted_value FROM hire_portal_submissions
      WHERE user_id = ? AND phase = 'onboarding' AND step_key = 'user-setup' AND completed_at IS NOT NULL`, [userId]);
    if (submitted?.encrypted_value) profileExperience = jsonObject(decryptGuardianIntake(jsonObject(submitted.encrypted_value))).serviceExperience || null;
  }
  const [[recorded]] = ctx.journey.onboarding_started_at ? await db.execute(`SELECT
    COALESCE(SUM(t.seconds),0) AS seconds, COUNT(t.payroll_claim_id) AS claims
    FROM hire_onboarding_time t JOIN hire_journeys j ON j.user_id=t.user_id AND j.agency_id=?
    WHERE t.user_id=?`, [agencyId, userId]) : [[]];
  return { candidate: ctx.user, companyName: ctx.agency.name, fingerprintingAvailable, ...(fingerprintingAvailable ? { fingerprintingInstructions: ctx.fingerprintingInstructions } : {}), revision: revisionOf(ctx.packet), phases: Object.fromEntries(['pre_hire','onboarding'].map(phase => [phase, {
    closed: packageClosed(phase, ctx.user, ctx.journey), preparing: phase === 'onboarding' && ctx.preparing,
    training: phase === 'onboarding' ? ctx.training : null,
    ...(phase === 'onboarding' ? { removedTraining } : {}),
    ...(phase === 'onboarding' ? { standardDocuments, standardDocumentsError, serviceProfiles, contractDefaults,
      ...(recorded ? { activityTime: { seconds: Number(recorded.seconds || 0), claims: Number(recorded.claims || 0) } } : {}),
      selectedServiceProfiles: ctx.packet.onboardingServiceProfiles ?? (serviceProfiles ? contractDefaults?.serviceProfiles : null) ?? (serviceProfiles && ctx.preparing && needsClinicalProfile(ctx.user) ? ['clinical'] : []), profileExperience } : {}),
    packageId: ctx.packet[packetKey(phase)] || null,
    suggestedPackageId: phase === 'onboarding' ? ctx.suggestedOnboardingPackageId : null,
    workflow: { resources: ctx.workflow.resources.filter(r => r.phase === phase), excludedResourceIds: ctx.workflow.excludedResourceIds || [] },
    completedResourceIds: submissions.filter(s => s.phase === phase).map(s => s.step_key),
    credentialReview: phase === 'pre_hire' ? credentialReview : null,
    files: [
      ...(phase === 'pre_hire' ? prehireFiles : []),
      ...staffEvidenceFiles.filter(file => file.phase === phase).map(({ id, title, kind }) => ({ id, title, kind })),
      ...workflowFiles.filter(file => file.phase === phase).map(({ id, title }) => ({ id, title, kind: 'workflow' }))
    ],
    tasks: tasks.filter(t => taskPhase(t, ctx.user.status) === phase).map(t => ({
      id: t.id, title: t.title, status: t.status, type: t.task_type,
      ...(t.completed_at ? { completedAt: t.completed_at } : {}),
      ...(t.task_type === 'training' && t.reference_id ? { moduleId: t.reference_id } : {}),
      signed: !!Number(t.signed), employmentAgreement: isEmploymentContract(t.metadata)
    }))
  }])) };
}
export async function saveHirePackageWorkspace({ userId, agencyId, actorId, phase, input }) {
  if (!['pre_hire','onboarding'].includes(phase)) fail('Choose pre-hire or onboarding.');
  const db = await pool.getConnection();
  try {
    await db.beginTransaction();
    const ctx = await context(userId, agencyId, db, true);
    if (packageClosed(phase, ctx.user, ctx.journey)) fail('This package has been submitted and is retained for review. Its contents cannot be changed here.', 409);
    if (input.revision !== revisionOf(ctx.packet)) fail('This person’s package changed. Reload it before saving your changes.', 409);
    const raw = input.workflow?.resources;
    if (!Array.isArray(raw) || raw.length > 80 || raw.some(r => !r || r.phase !== phase || !String(r.title || '').trim())) fail('Give every step a title and keep it in the selected process.');
    const resources = sanitizeWorkflow({ resources: raw }).resources;
    if (resources.length !== raw.length) fail('Give each step a valid identifier and title.');
    const other = ctx.workflow.resources.filter(r => r.phase !== phase);
    if (resources.length + other.length > 80) fail('Keep the combined packages within 80 additional steps.');
    if (new Set([...resources, ...other].map(r => r.id)).size !== resources.length + other.length) fail('Each step must have a unique identifier across both packages.');
    const previous = ctx.workflow.resources.filter(r => r.phase === phase);
    const [completed] = await db.execute('SELECT step_key FROM hire_portal_submissions WHERE user_id = ? AND phase = ? AND completed_at IS NOT NULL', [userId, phase]);
    for (const saved of completed) {
      const old = previous.find(r => r.id === saved.step_key);
      if (old && JSON.stringify(sanitizeWorkflow({ resources: [old] }).resources[0]) !== JSON.stringify(resources.find(r => r.id === old.id))) fail('A completed step cannot be changed or removed. Add a new step for the new requirement.', 409);
    }
    const packageId = input.packageId == null || input.packageId === '' ? null : Number(input.packageId);
    if (packageId !== null && (!Number.isSafeInteger(packageId) || packageId < 1)) fail('Choose a valid collection.');
    if (packageId) {
      const [[pkg]] = await db.execute('SELECT agency_id, package_type, is_active FROM onboarding_packages WHERE id = ?', [packageId]);
      if (!pkg || !Number(pkg.is_active) || pkg.package_type !== phase || (pkg.agency_id && Number(pkg.agency_id) !== agencyId)) fail('Choose an active collection for this process and organization.');
    }
    for (const resource of resources) {
      if (resource.kind === 'document') {
        const [[doc]] = await db.execute('SELECT * FROM document_templates WHERE id = ?', [resource.templateId]);
        if (!doc || !Number(doc.is_active) || (doc.agency_id && Number(doc.agency_id) !== agencyId)) fail(`Choose an available document template for ${resource.title}.`);
        assertHireFormReady(doc);
      } else if (resource.kind === 'fingerprinting') {
        if (!completed.some(saved => saved.step_key === resource.id)) await assertHireFingerprintingAvailable(agencyId, db);
      } else if (resource.required && !resource.url) fail(`Attach a secure link for ${resource.title}.`);
    }
    const newDocuments = resources.filter(r => r.kind === 'document' && !previous.some(p => p.kind === 'document' && Number(p.templateId) === Number(r.templateId))).map(r => r.templateId);
    const preparing = phase === 'onboarding' && ctx.preparing;
    if (!preparing && newDocuments.length && !packageId) fail('Choose a document collection to assign the additional document templates.');
    if (!preparing && packageId && (packageId !== Number(ctx.packet[packetKey(phase)]) || newDocuments.length)) {
      await assignPackageToUser({ packageId, userId, agencyId, assignedByUserId: actorId, connection: db, documentsOnly: phase === 'pre_hire', reusePhaseItems: true, additionalModules: ctx.training.moduleIds, additionalTracks: ctx.training.trackIds, additionalDocuments: resources.filter(r => r.kind === 'document').map(r => r.templateId) });
    }
    const removed = previous.filter(r => !resources.some(n => n.id === r.id)).map(r => r.id);
    const retainedExclusions = (ctx.workflow.excludedResourceIds || []).filter(id => !resources.some(r => r.id === id));
    const packet = { ...ctx.packet, [packetKey(phase)]: packageId, ...(phase === 'onboarding' ? { onboardingTraining: ctx.training } : {}), workflow: { ...ctx.packet.workflow,
      resources: [...other, ...resources], excludedResourceIds: [...new Set([...retainedExclusions, ...removed])] } };
    await db.execute(`INSERT INTO hire_portal_packets (user_id, agency_id, config_json) VALUES (?, ?, ?)
      ON DUPLICATE KEY UPDATE config_json = VALUES(config_json)`, [userId, agencyId, JSON.stringify(packet)]);
    await db.execute('INSERT INTO user_activity_log (action_type, user_id, agency_id, metadata) VALUES (?, ?, ?, ?)',
      ['hire_package_updated', actorId, agencyId, JSON.stringify({ targetUserId: userId, phase, packageId, preparing, resourceIds: resources.map(r => r.id) })]);
    await db.commit();
    return { revision: revisionOf(packet) };
  } catch (error) { await db.rollback(); throw error; }
  finally { db.release(); }
}


async function submittedWorkflowFiles(userId, agencyId, id, db) {
  const [rows] = await db.execute(`SELECT s.phase,s.step_key,s.encrypted_value
    FROM hire_portal_submissions s JOIN hire_journeys j ON j.user_id=s.user_id AND j.agency_id=?
    WHERE s.user_id=? AND s.completed_at IS NOT NULL AND s.encrypted_value IS NOT NULL
      AND (s.phase='onboarding' AND j.onboarding_completed_at IS NOT NULL OR s.phase='pre_hire' AND j.prehire_completed_at IS NOT NULL)
      AND (? IS NULL OR CONCAT(s.phase, ':', s.step_key)=?)`, [agencyId, userId, id, id]);
  const files = [];
  for (const row of rows) {
    const value = jsonObject(decryptGuardianIntake(jsonObject(row.encrypted_value)));
    const path = value.path || value.receiptPath;
    if (typeof path !== 'string' || !path) continue;
    files.push({ id: `${row.phase}:${row.step_key}`, phase: row.phase,
      title: value.title || value.name || row.step_key, path, contentType: value.mime || value.mimeType || (value.receiptPath ? 'application/pdf' : null) });
  }
  return files;
}

export async function readHirePackageArtifact({ userId, agencyId, kind, id, canReadSigned }, db = pool) {
  if (kind === 'agreement') {
    const { readIssuedAgreement } = await import('./hireIssuedAgreement.service.js');
    return readIssuedAgreement({ userId, agencyId, id, canReadSigned }, db);
  }
  const StorageService = (await import('./storage.service.js')).default;
  if (kind === 'assigned') {
    // A retained assignment wins even when its file is missing. Substituting
    // the current template could show a different version of the agreement.
    const [[row]] = await db.execute(`SELECT t.title, t.metadata, u.id AS snapshot_id,
      u.template_type AS snapshot_type, u.file_path AS snapshot_file, u.html_content AS snapshot_html,
      d.template_type, d.file_path, d.html_content
      FROM tasks t LEFT JOIN user_specific_documents u ON u.task_id=t.id AND u.user_id=t.assigned_to_user_id
      LEFT JOIN document_templates d ON d.id=t.reference_id AND (d.agency_id=t.assigned_to_agency_id OR d.agency_id IS NULL)
        AND (d.user_id IS NULL OR d.user_id=t.assigned_to_user_id) AND d.organization_id IS NULL
      WHERE t.id=? AND t.assigned_to_user_id=? AND t.assigned_to_agency_id=? AND t.task_type='document'
        AND COALESCE(t.document_action_type,'') <> 'countersignature' ORDER BY u.id DESC LIMIT 1`, [id,userId,agencyId]);
    if (!row || (!row.snapshot_id && isEmploymentContract(row.metadata))) return null;
    const type = row.snapshot_id ? row.snapshot_type : row.template_type;
    const file = row.snapshot_id ? row.snapshot_file : row.file_path;
    const html = row.snapshot_id ? row.snapshot_html : row.html_content;
    let bytes;
    if (type === 'pdf' && file) bytes = await StorageService.readObject(file);
    else if (type === 'html' && html) {
      const { default: signer } = await import('./documentSigning.service.js');
      const branded = await signer.applyPacketBrandChromeToHtml(html, { agencyId });
      bytes = await signer.convertHTMLToPDF(branded.html, { ...branded.pdfOptions, disableFallback: true });
    } else return null;
    return { bytes, filename: row.title + '.pdf', contentType: 'application/pdf' };
  }
  if (kind === 'signed') {
    if (!Number.isSafeInteger(Number(id)) || Number(id) < 1) return null;
    const [[row]] = await db.execute(`SELECT s.user_id,s.signed_pdf_path,s.pdf_hash,s.signed_at,t.title
      FROM tasks t JOIN signed_documents s ON s.task_id=t.id AND s.user_id=t.assigned_to_user_id
      WHERE t.id=? AND t.assigned_to_user_id=? AND t.assigned_to_agency_id=?
        AND t.task_type='document' AND t.status='completed' AND s.signed_pdf_path IS NOT NULL
      ORDER BY s.signed_at DESC,s.id DESC LIMIT 1`, [id, userId, agencyId]);
    if (!row) return null;
    const { readStoredSignedArtifact } = await import('./storedSignedArtifact.service.js');
    const bytes = await readStoredSignedArtifact(row, {
      expectedSignerUserId: userId, readObjectBuffer: StorageService.readObjectBuffer.bind(StorageService)
    });
    return { bytes, filename: `${row.title}.pdf`, contentType: 'application/pdf' };
  }
  if (kind === 'workflow') {
    const [file] = await submittedWorkflowFiles(userId, agencyId, id, db);
    if (!file) return null;
    return { bytes: await StorageService.readObject(file.path), filename: file.title,
      contentType: file.contentType || 'application/octet-stream' };
  }
  if (kind === 'receipt') {
    const files = await listPrehireReceiptFiles(userId, agencyId, db);
    const file = files.find(file => Number(file.id) === Number(id));
    if (!file) return null;
    const [[row]] = await db.execute('SELECT storage_path FROM user_admin_docs WHERE id=? AND user_id=? AND COALESCE(is_deleted,0)=0', [id, userId]);
    if (!row?.storage_path) return null;
    return { bytes: await StorageService.readObject(row.storage_path), filename: file.title, contentType: 'application/octet-stream' };
  }
  if (kind === 'agreement_evidence' || kind === 'onboarding_evidence') {
    if (!Number.isSafeInteger(Number(id)) || Number(id) < 1) return null;
    const docType = kind === 'agreement_evidence' ? 'employment_contract' : 'onboarding_step_evidence';
    const [[row]] = await db.execute(
      'SELECT storage_path, note_text, original_name, title FROM user_admin_docs WHERE id=? AND user_id=? AND doc_type=? AND COALESCE(is_deleted,0)=0',
      [id, userId, docType]
    );
    let details = {};
    try { details = JSON.parse(row?.note_text || '{}'); } catch { /* ignore */ }
    if (!row?.storage_path || Number(details?.agencyId) !== Number(agencyId)) return null;
    return {
      bytes: await StorageService.readObject(row.storage_path),
      filename: row.original_name || `${row.title || 'evidence'}.pdf`,
      contentType: 'application/pdf'
    };
  }
  return null;
}
