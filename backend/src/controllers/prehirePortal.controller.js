import {readContractHandbookReference,portalContractHandbookAgency} from '../services/contractHandbookReferences.service.js';
import { hireAccountModeForUser, hireModeRequiresPortalPassword } from '../utils/hireAccountMode.js';
import { loadPortalPrehireExtras, resolveJobDescriptionIdForCandidate } from '../services/hirePortalExtras.service.js';
import { onboardingPasswordReady } from '../utils/hirePortalWorkflow.js';
import { isEmploymentContract } from '../utils/contractSignatureFields.js';
import { handbookResponseForReader } from '../services/workplaceHandbookAccess.js';
import { answerPublishedHandbook } from '../services/workplaceHandbookAnswer.service.js';
import { buildPortalWorkflow, portalPacket, portalStepSubmissions, requiredSubmissionKeys } from '../services/hirePortalWorkflow.service.js';
import { findContractPlaceholders } from '../utils/contractPlaceholders.js';
/**
 * Pre-hire candidate portal controller.
 *
 * All routes in this controller are protected by authenticatePrehireToken —
 * no full login required. `req.portalUser` is the validated candidate.
 */
import pool from '../config/database.js';
import { isItscoPacketChromeAgency } from '../services/packetBrandChrome.service.js';
import { hirePortalUrl } from '../utils/publicPortalUrl.js';
import { savePrehireSignedReceipt } from '../services/prehireSignedReceipt.service.js';
import { journeyTasks, getJourney, listPrehireReceiptFiles, linkPrehireReceiptFile, taskPhase, taskProgress, completeOnboarding, recordOnboardingActivity } from '../services/hireJourney.service.js';
import User from '../models/User.model.js';
import HiringNote from '../models/HiringNote.model.js';
import EmailService from '../services/email.service.js';
import { syncLifecycleItems } from '../services/lifecycleSync.service.js';
import { mergePrehireDocuments } from '../utils/prehireConfigSanitize.js';
import { sanitizeJobDescriptionSections } from '../utils/jobDescriptionSectionsSanitize.js';
import { buildBackgroundCheckLegalCopy } from '../utils/backgroundCheckLegalCopy.js';
import { isCandidateSubmissionAdminDoc } from '../utils/employeeVisibleAdminDocs.js';

function resolveBaseUrl(req) {
  const proto = (req.get('x-forwarded-proto') || req.protocol || 'https').split(',')[0].trim();
  const host = req.get('x-forwarded-host') || req.get('host');
  return `${proto}://${host}`;
}

function normalizeUploadsPath(p) {
  if (!p) return null;
  let cleaned = String(p);
  if (cleaned.startsWith('/')) cleaned = cleaned.slice(1);
  if (cleaned.startsWith('uploads/')) cleaned = cleaned.substring('uploads/'.length);
  return cleaned;
}

function resolveLogoUrl(req, raw) {
  if (!raw) return null;
  if (raw.logo_url && String(raw.logo_url).startsWith('http')) return raw.logo_url;
  const baseUrl = resolveBaseUrl(req);
  const cleaned = normalizeUploadsPath(raw.logo_path || raw.packet_logo_path);
  if (cleaned) return `${baseUrl}/uploads/${cleaned}`;
  return raw.logo_url || (isItscoPacketChromeAgency(raw) ? '/assets/itsco/logo.png' : null);
}

function resolveProfilePhotoUrl(req, photoPath) {
  const cleaned = normalizeUploadsPath(photoPath);
  if (!cleaned) return null;
  return `${resolveBaseUrl(req)}/uploads/${cleaned}`;
}

export function buildAgencyBranding(req, raw) {
  if (!raw) return null;
  const palette = (() => {
    try {
      return typeof raw.color_palette === 'string' ? JSON.parse(raw.color_palette) : (raw.color_palette || {});
    } catch {
      return {};
    }
  })();
  const theme = (() => {
    try {
      return typeof raw.theme_settings === 'string' ? JSON.parse(raw.theme_settings) : (raw.theme_settings || {});
    } catch {
      return {};
    }
  })();
  const primaryColor = theme.hirePrimaryColor || (isItscoPacketChromeAgency(raw) ? '#243b53' : palette.primary || theme.primaryColor || theme.primary_color || '#1d4ed8');
  const secondaryColor = palette.secondary || theme.secondaryColor || theme.secondary_color || primaryColor;
  const accentColor = palette.accent || theme.accentColor || theme.accent_color || secondaryColor || primaryColor;
  return {
    id: raw.id,
    name: raw.name,
    officialName: raw.official_name || null,
    legalName: raw.official_name || raw.name || null,
    streetAddress: raw.street_address || null,
    city: raw.city || null,
    state: raw.state || null,
    postalCode: raw.postal_code || null,
    logoUrl: resolveLogoUrl(req, raw),
    phoneNumber: raw.phone_number || null,
    portalUrl: raw.portal_url || null,
    primaryColor,
    secondaryColor,
    accentColor,
    sidebarColor: theme.sidebarColor || theme.sidebar_color || palette.sidebar || null,
    fontFamily: theme.hireFontFamily || (isItscoPacketChromeAgency(raw) ? '"Plotline Inter", Inter, system-ui, sans-serif' : theme.fontFamily || palette.fontFamily || null),
    palette,
    theme
  };
}

async function loadSupportTeam(req, agencyId) {
  if (!agencyId) return { label: 'People Operations', members: [] };
  try {
    const [rows] = await pool.execute(
      `SELECT u.id, u.first_name, u.last_name, u.profile_photo_path
       FROM users u
       INNER JOIN user_agencies ua ON ua.user_id = u.id
       WHERE ua.agency_id = ?
         AND u.is_active = TRUE
         AND (u.is_archived = FALSE OR u.is_archived IS NULL)
         AND u.role IN ('admin', 'super_admin', 'agency_admin')
       ORDER BY u.first_name ASC, u.last_name ASC
       LIMIT 3`,
      [agencyId]
    );
    return {
      label: 'People Operations',
      members: (rows || []).map((r) => ({
        id: r.id,
        firstName: r.first_name || '',
        lastName: r.last_name || '',
        initials: `${(r.first_name || '')[0] || ''}${(r.last_name || '')[0] || ''}`.toUpperCase() || 'PO',
        photoUrl: resolveProfilePhotoUrl(req, r.profile_photo_path)
      }))
    };
  } catch {
    return { label: 'People Operations', members: [] };
  }
}

export async function findHirePortalAgency(userId, agencyId = null) {
  const [[agency]] = await pool.execute(
    `SELECT a.id, a.name, a.official_name, a.logo_url, a.logo_path, a.color_palette, a.theme_settings,
            a.phone_number, a.portal_url, a.slug, a.custom_domain, a.organization_type, a.feature_flags,
            a.street_address, a.city, a.state, a.postal_code
     FROM agencies a
     JOIN user_agencies ua ON ua.agency_id = a.id
     LEFT JOIN hire_portal_packets hp ON hp.user_id = ua.user_id AND hp.agency_id = a.id
     WHERE ua.user_id = ? AND (? IS NULL OR a.id = ?)
     ORDER BY (hp.user_id IS NOT NULL) DESC, a.id
     LIMIT 1`,
    [userId, agencyId, agencyId]
  );
  return agency || null;
}

// ─── GET /api/prehire-portal/:token ─────────────────────────────────────────
// Returns portal state: candidate info, org info, tasks, overall progress.

export const getPortal = async (req, res, next) => {
  try {
    const { id: userId } = req.portalUser;

    // Candidate info (full record)
    const user = await User.findById(userId);
    if (!user) return res.status(404).json({ error: { message: 'User not found.' } });

    // Agency / org info + branding
    let agency = null;
    let agencyRaw = null;
    let supportTeam = { label: 'People Operations', members: [] };
    try {
      agencyRaw = await findHirePortalAgency(userId, req.hireAgencyId);
      if (agencyRaw) {
        agency = buildAgencyBranding(req, agencyRaw);
        supportTeam = await loadSupportTeam(req, agencyRaw.id);
      }
    } catch { /* ignore */ }
    if (!agencyRaw) return res.status(404).json({ error: { message: 'Pre-hire organization not found.' } });

    // Hiring profile (role, stage)
    let hiringProfile = null;
    try {
      const [hRows] = await pool.execute(
        `SELECT applied_role, stage, cover_letter_text, languages_json, references_json, job_description_id
         FROM hiring_profiles WHERE candidate_user_id = ? LIMIT 1`,
        [userId]
      );
      hiringProfile = hRows[0] || null;
    } catch {
      try {
        const [hRows] = await pool.execute(
          `SELECT applied_role, stage FROM hiring_profiles WHERE candidate_user_id = ? LIMIT 1`,
          [userId]
        );
        hiringProfile = hRows[0] || null;
      } catch { /* ignore */ }
    }

    const featureFlags = (() => {
      try {
        const raw = agencyRaw?.feature_flags;
        return typeof raw === 'string' ? JSON.parse(raw) : (raw || {});
      } catch {
        return {};
      }
    })();
    const hireAccountMode = hireAccountModeForUser({feature_flags:featureFlags},user);
    // Choose the work username in pre-hire; set the password during onboarding account setup.
    const usernameChosen = Boolean(user.work_email && String(user.work_email).includes('@'));
    const passwordFinalized = Boolean((hireAccountMode!=='app_only'||user.password_hash)&&(
      user.sso_password_override === 1
      || user.sso_password_override === true
      || user.sso_password_override === '1'
    ));
    const accountSetupComplete = usernameChosen;

    const allTasks = await journeyTasks(userId, user.status);
    const currentPhase = user.status === 'ONBOARDING' ? 'onboarding' : 'pre_hire';
    const tasks = allTasks.filter((t) => t.phase === currentPhase);
    const journey = await getJourney(userId) || {};

    const totalTasks = tasks.length;
    const completedTasks = tasks.filter(t => t.status === 'completed').length;
    // Progress % is based on required tasks only when any are marked required; falls back to all tasks
    const requiredTasks = tasks.filter(t => t.isRequired);
    const completedRequired = requiredTasks.filter(t => t.status === 'completed').length;
    const allDone = totalTasks > 0 && completedTasks === totalTasks;
    const requiredComplete = requiredTasks.length > 0
      ? completedRequired === requiredTasks.length
      : (totalTasks === 0 || allDone);

    const status = String(user.status || '').toUpperCase();
    let portalPhase = 'pre_hire';
    if (status === 'PREHIRE_REVIEW') portalPhase = 'review';
    else if (status === 'ONBOARDING') {
      portalPhase = (
        hireModeRequiresPortalPassword(hireAccountMode)
        && usernameChosen
        && !passwordFinalized
        && requiredComplete
        && tasks.length > 0
      )
        ? 'finalize_login'
        : 'onboarding';
    } else if (status === 'PENDING_SETUP' || status === 'PREHIRE_OPEN') {
      portalPhase = hireModeRequiresPortalPassword(hireAccountMode) && !usernameChosen
        ? 'account_setup'
        : 'pre_hire';
    }
    const token = String(req.params.token || '');
    const portalPath = token ? `/pre-hire/${token}` : null;
    const portalLink = hirePortalUrl(token);

    let credentialPacket = null;
    try {
      const { getCredentialPacketForPortal } = await import('../services/onboardingCredentialPacket.service.js');
      credentialPacket = await getCredentialPacketForPortal(userId);
    } catch {
      credentialPacket = null;
    }

    const extras = await loadPortalPrehireExtras({ userId, agencyId: agencyRaw?.id, hiringProfile });
    const backgroundCheck = await (async () => {
      try {
        const { getBackgroundCheckAuthorizationSummary } = await import('../services/backgroundCheckAuthorization.service.js');
        return await getBackgroundCheckAuthorizationSummary(userId, agencyRaw?.id);
      } catch {
        return { signed: false };
      }
    })();
    const workflow = await buildPortalWorkflow({ user, agencyId: agencyRaw.id, tasks,
      prehireTasks: allTasks.filter((t) => t.phase === 'pre_hire'), extras, backgroundCheck, hireAccountMode, journey });
    const canFinalizeLogin = hireModeRequiresPortalPassword(hireAccountMode) && usernameChosen && !passwordFinalized && onboardingPasswordReady(user, workflow, journey);
    if (status === 'ONBOARDING') portalPhase = journey?.onboardingCompletedAt ? 'onboarding_review' : canFinalizeLogin ? 'finalize_login' : 'onboarding';

    res.json(handbookResponseForReader({
      candidate: {
        id: user.id,
        firstName: user.first_name,
        lastName: user.last_name,
        email: user.personal_email || user.email,
        workEmail: user.work_email || null,
        personalEmail: user.personal_email || null,
        status: user.status,
        appliedRole: hiringProfile?.applied_role || null,
        ssoPasswordOverride: passwordFinalized,
        accountSetupComplete,
        usernameChosen,
        passwordFinalized,
        canFinalizeLogin
      },
      agency,
      supportTeam,
      tasks,
      journey,
      prehireTasks: allTasks.filter((t) => t.phase === 'pre_hire'),
      portalLink,
      portalPath,
      tokenExpiresAt: user.passwordless_token_expires_at || null,
      credentialPacket,
      portalPhase,
      hireAccountMode,
      hiringProfile: hiringProfile
        ? {
            appliedRole: hiringProfile.applied_role || null,
            stage: hiringProfile.stage || null,
            coverLetter: hiringProfile.cover_letter_text || hiringProfile.cover_letter || null,
            languages: (() => {
              try {
                const raw = hiringProfile.languages_json;
                return typeof raw === 'string' ? JSON.parse(raw) : (raw || null);
              } catch {
                return null;
              }
            })()
          }
        : null,
      missingContract: currentPhase === 'pre_hire' && !tasks.some((t) => t.metadata.contractGeneration || t.metadata.employmentContract),
      workflow,
      progress: workflow.progress[currentPhase],
      backgroundCheck,
      backgroundCheckLegal: buildBackgroundCheckLegalCopy(agencyRaw || {}, {
        legalName: `${user.first_name || ''} ${user.last_name || ''}`.trim()
      }),
      ...extras
    }));
  } catch (e) { next(e); }
};

// ─── GET /api/prehire-portal/:token/tasks/:taskId ────────────────────────────
// Get a single task for document signing — verifies the task belongs to this candidate.

export const getPortalTask = async (req, res, next, { previewOnly = false } = {}) => {
  try {
    const { id: userId } = req.portalUser;
    const taskId = parseInt(req.params.taskId, 10);
    if (!taskId) return res.status(400).json({ error: { message: 'Invalid task ID.' } });

    const [rows] = await pool.execute(
      `SELECT t.*, dt.name as template_name, dt.html_content, dt.field_definitions,
              dt.document_type, dt.document_action_type as template_action_type,
              dt.template_type, dt.file_path
       FROM tasks t
       LEFT JOIN document_templates dt ON dt.id = t.reference_id
       WHERE t.id = ? AND t.assigned_to_user_id = ?
         AND (t.document_action_type IS NULL OR t.document_action_type != 'countersignature')
       LIMIT 1`,
      [taskId, userId]
    );

    if (!rows.length) return res.status(404).json({ error: { message: 'Task not found.' } });

    const task = rows[0];
    const metadata = (() => {
      try { return typeof task.metadata === 'string' ? JSON.parse(task.metadata) : (task.metadata || {}); }
      catch { return {}; }
    })();

    // Generated contracts store HTML on user_specific_documents; reference_id is the USD id
    // (not a document_templates row), so fall back when the library join is empty.
    let docName = task.template_name || null;
    let htmlContent = task.html_content || null;
    let filePath = task.file_path || null;
    let documentType = task.document_type || null;
    let templateType = task.template_type || null;
    let fieldDefs = (() => {
      try { return typeof task.field_definitions === 'string' ? JSON.parse(task.field_definitions) : (task.field_definitions || null); }
      catch { return null; }
    })();

    { // Prefer the task's retained document over a mutable library template.
      try {
        const UserSpecificDocument = (await import('../models/UserSpecificDocument.model.js')).default;
        const usd = await UserSpecificDocument.findByTask(taskId)
          || ((metadata.contractGeneration || metadata.autoFromSendPreHire) && task.reference_id ? await UserSpecificDocument.findById(task.reference_id) : null);
        if (usd && Number(usd.user_id) === Number(userId)) {
          docName = usd.name || docName || task.title;
          htmlContent = usd.html_content || null;
          filePath = usd.file_path || null;
          templateType = usd.template_type || 'html';
          documentType = documentType || 'contract';
          fieldDefs = null;
          if (usd.field_definitions) {
            try {
              fieldDefs = typeof usd.field_definitions === 'string'
                ? JSON.parse(usd.field_definitions)
                : usd.field_definitions;
            } catch { /* keep prior */ }
          }
        }
      } catch { /* ignore */ }
    }

    if (task.status !== 'completed' && htmlContent && findContractPlaceholders(htmlContent).length
      && (metadata.contractGeneration || metadata.employmentContract || metadata.autoFromSendPreHire)) {
      return res.status(409).json({ error: { message: 'People Operations needs to regenerate this employment agreement with your completed details before you can review and sign it.' } });
    }
    if (!previewOnly && task.document_action_type !== 'review' && task.status !== 'completed' && templateType === 'pdf' && filePath && !fieldDefs?.length) {
      const StorageService = (await import('../services/storage.service.js')).default;
      const { detectPdfFormFields } = await import('../utils/pdfFormFields.js');
      fieldDefs = await detectPdfFormFields(await StorageService.readObject(filePath));
    }

    const cosigners = [];
    if (!previewOnly) try {
      const [csRows] = await pool.execute(
        `SELECT t.id, t.status, t.audit_trail, t.countersign_signed_at, t.countersign_role_label, t.countersign_signer_user_id,
                u.first_name, u.last_name
         FROM tasks t
         LEFT JOIN users u ON u.id = COALESCE(t.countersign_signer_user_id, t.assigned_to_user_id)
         WHERE t.reference_id = ?
           AND (
             t.document_action_type = 'countersignature'
             OR t.countersign_signer_user_id IS NOT NULL
           )
         ORDER BY t.id ASC`,
        [taskId]
      );
      for (const row of csRows || []) {
        let trail = {};
        try {
          trail = typeof row.audit_trail === 'string' ? JSON.parse(row.audit_trail) : (row.audit_trail || {});
        } catch { trail = {}; }
        const name = `${row.first_name || ''} ${row.last_name || ''}`.trim();
        cosigners.push({
          taskId: row.id,
          name,
          roleLabel: row.countersign_role_label || 'Cosigner',
          signed: row.status === 'completed',
          signatureData: trail.signatureData || trail.portalSignature?.data || null,
          signedAt: row.countersign_signed_at || trail.signedAt || trail.completedAt || null
        });
      }
      if (!cosigners.length && Array.isArray(metadata.cosigners)) {
        for (const c of metadata.cosigners) {
          let name = '';
          try {
            const u = await User.findById(c.userId);
            name = `${u?.first_name || ''} ${u?.last_name || ''}`.trim();
          } catch { /* ignore */ }
          cosigners.push({
            taskId: null,
            name,
            roleLabel: c.roleLabel || 'Cosigner',
            signed: false,
            signatureData: null,
            signedAt: null
          });
        }
      }
    } catch { /* ignore */ }

    const [[signedFile]] = await pool.execute('SELECT signed_pdf_path FROM signed_documents WHERE task_id = ? AND user_id = ? LIMIT 1', [taskId, userId]);
    res.json({
      id: task.id,
      taskType: task.task_type,
      actionType: task.document_action_type,
      title: task.title,
      description: task.description,
      status: task.status,
      referenceId: task.reference_id,
      metadata,
      signedFileUrl: task.status === 'completed' && signedFile?.signed_pdf_path ? (req.hireLibraryContext ? `/onboarding-packages/my-record/tasks/${taskId}/signed-file` : `/prehire-portal/${req.params.token}/tasks/${taskId}/signed-file`) : null,
      document: (htmlContent || filePath || task.reference_id) ? {
        name: docName || task.title,
        htmlContent: htmlContent || null,
        filePath: filePath || null,
        documentType,
        templateType: templateType || (htmlContent ? 'html' : null),
        fieldDefinitions: fieldDefs
      } : null,
      auditTrail: (() => {
        try { return typeof task.audit_trail === 'string' ? JSON.parse(task.audit_trail) : (task.audit_trail || {}); }
        catch { return {}; }
      })(),
      cosigners
    });
  } catch (e) { next(e); }
};

// ─── POST /api/prehire-portal/:token/tasks/:taskId/consent ──────────────────

export const portalConsent = async (req, res, next) => {
  try {
    const { id: userId } = req.portalUser;
    const taskId = parseInt(req.params.taskId, 10);
    await ensureTaskOwnership(taskId, userId);

    const { consentGiven, consentTimestamp } = req.body;

    const [existing] = await pool.execute(
      'SELECT id, audit_trail FROM tasks WHERE id = ?',
      [taskId]
    );
    if (!existing.length) return res.status(404).json({ error: { message: 'Task not found.' } });

    const trail = parseJson(existing[0].audit_trail);
    trail.portalConsent = {
      given: !!consentGiven,
      timestamp: consentTimestamp || new Date().toISOString(),
      userId,
      via: 'prehire_portal'
    };

    await pool.execute(
      'UPDATE tasks SET audit_trail = ? WHERE id = ?',
      [JSON.stringify(trail), taskId]
    );

    res.json({ ok: true, consentGiven: !!consentGiven });
  } catch (e) { next(e); }
};

// ─── POST /api/prehire-portal/:token/tasks/:taskId/intent ───────────────────

export const portalIntent = async (req, res, next) => {
  try {
    const { id: userId } = req.portalUser;
    const taskId = parseInt(req.params.taskId, 10);
    await ensureTaskOwnership(taskId, userId);

    const { intendedAction } = req.body;

    const [existing] = await pool.execute(
      'SELECT id, audit_trail FROM tasks WHERE id = ?',
      [taskId]
    );
    if (!existing.length) return res.status(404).json({ error: { message: 'Task not found.' } });

    const trail = parseJson(existing[0].audit_trail);
    trail.portalIntent = {
      intendedAction: intendedAction || 'sign',
      timestamp: new Date().toISOString(),
      userId,
      via: 'prehire_portal'
    };

    await pool.execute(
      'UPDATE tasks SET audit_trail = ? WHERE id = ?',
      [JSON.stringify(trail), taskId]
    );

    res.json({ ok: true });
  } catch (e) { next(e); }
};

// ─── POST /api/prehire-portal/:token/tasks/:taskId/sign ─────────────────────
// Candidate signs (or acknowledges) a document task in the portal.
// Delegates to the existing DocumentSigningService for PDF generation.

export const portalSign = async (req, res, next) => {
  let lockConnection, lockName;
  try {
    const { id: userId, first_name, last_name } = req.portalUser;
    const taskId = parseInt(req.params.taskId, 10);
    await ensureTaskOwnership(taskId, userId);

    const { signatureData, fieldValues } = req.body;
    if (!signatureData) {
      return res.status(400).json({ error: { message: 'Signature data is required.' } });
    }

    // Cross-replica retries must share the same retained signature.
    lockConnection = await pool.getConnection();
    const name = `hire-portal-sign:${taskId}`;
    const [[lock]] = await lockConnection.execute('SELECT GET_LOCK(?, 0) AS acquired', [name]);
    if (Number(lock?.acquired) !== 1) {
      return res.status(409).json({ error: { message: 'Your signature is already being saved. Wait a moment and check the document again.' } });
    }
    lockName = name;

    // Delegate to document signing service — same logic as authenticated staff signing
    const DocumentSigningService = (await import('../services/documentSigning.service.js')).default;

    const result = await DocumentSigningService.signTask({
      taskId,
      userId,
      signerName: `${first_name} ${last_name}`.trim(),
      signatureData,
      fieldValues: fieldValues || {},
      documentAnnotations: req.body?.documentAnnotations || [],
      context: 'prehire_portal',
      ipAddress: req.ip
    });

    // Mark task complete
    const [completion] = await pool.execute(
      `UPDATE tasks SET status = 'completed', completed_at = COALESCE(completed_at, NOW()) WHERE id = ? AND status <> 'completed'`,
      [taskId]
    );

    try {
      const [metaRows] = await pool.execute(`SELECT title, metadata FROM tasks WHERE id = ? LIMIT 1`, [taskId]);
      const meta = parseJson(metaRows[0]?.metadata);
      if (completion.affectedRows && (meta.contractGeneration || meta.autoFromSendPreHire)) {
        const title = metaRows[0]?.title || 'Employment agreement';
        try {
          await pool.execute(
            `INSERT INTO user_admin_docs (user_id, title, doc_type, note_text, created_by_user_id, is_legal_hold)
             VALUES (?, ?, 'employment_contract', ?, ?, 1)`,
            [userId, title, 'Signed employment contract — legal hold. Do not delete.', userId]
          );
        } catch {
          /* column or table may not exist */
        }
      }
    } catch { /* ignore */ }

    await maybeAdvanceCandidateStatus(userId);
    res.json({ ok: true, taskId, signedAt: result.signedDocument?.signed_at, alreadyFinalized: !!result.alreadyFinalized });
  } catch (e) { next(e); }
  finally {
    if (lockConnection) {
      try { if (lockName) await lockConnection.execute('SELECT RELEASE_LOCK(?)', [lockName]); }
      catch { lockConnection.destroy(); lockConnection = null; }
      finally { lockConnection?.release(); }
    }
  }
};

// ─── POST /api/prehire-portal/:token/tasks/:taskId/acknowledge ──────────────
// For review-only (no signature) tasks — candidate acknowledges they've read it.

export const portalAcknowledge = async (req, res, next) => {
  try {
    const { id: userId } = req.portalUser;
    const taskId = parseInt(req.params.taskId, 10);
    await ensureTaskOwnership(taskId, userId);

    const [existing] = await pool.execute(
      'SELECT id, task_type, document_action_type, status FROM tasks WHERE id = ?',
      [taskId]
    );
    if (!existing.length) return res.status(404).json({ error: { message: 'Task not found.' } });

    if (existing[0].document_action_type !== 'review') return res.status(400).json({ error: { message: 'This document requires a signature.' } });
    const db = await pool.getConnection();
    try {
      await db.beginTransaction();
      const [[task]] = await db.execute('SELECT * FROM tasks WHERE id = ? AND assigned_to_user_id = ? FOR UPDATE', [taskId, userId]);
      const [[retained]] = await db.execute('SELECT id FROM user_specific_documents WHERE task_id = ? AND user_id = ?', [taskId, userId]);
      if (!retained) {
        const [[template]] = await db.execute('SELECT * FROM document_templates WHERE id = ?', [task.reference_id]);
        if (!template) throw Object.assign(new Error('The assigned document is unavailable.'), { status: 400 });
        let filePath = template.file_path || null;
        if (filePath) {
          const StorageService = (await import('../services/storage.service.js')).default;
          const { randomUUID } = await import('node:crypto');
          const bytes = await StorageService.readObject(filePath);
          const saved = await StorageService.saveAdminDoc(bytes, `acknowledged-${userId}-${randomUUID()}.pdf`, 'application/pdf');
          filePath = saved.relativePath;
        }
        await db.execute(
          `INSERT INTO user_specific_documents (user_id, task_id, name, description, template_type, html_content, file_path, document_action_type, created_by_user_id)
           VALUES (?, ?, ?, ?, ?, ?, ?, 'review', ?)`,
          [userId, taskId, task.title, 'Retained document acknowledged by employee', template.template_type,
            template.html_content || null, filePath, userId]);
      }
      await db.execute("UPDATE tasks SET status = 'completed', completed_at = COALESCE(completed_at, NOW()) WHERE id = ?", [taskId]);
      await db.commit();
    } catch (e) { await db.rollback(); throw e; }
    finally { db.release(); }

    // Sync lifecycle checklist so the staff-facing lifecycle tab reflects the acknowledged document
    setImmediate(() => syncLifecycleItems(userId).catch(() => {}));

    await maybeAdvanceCandidateStatus(userId);

    res.json({ ok: true, acknowledgedAt: new Date().toISOString() });
  } catch (e) { next(e); }
};

// ─── POST /api/prehire-portal/:token/complete ────────────────────────────────
// A candidate closes the current process; staff controls the next lifecycle transition.
export async function portalStateForUser(userId, { agencyId = null } = {}) {
  const user = await User.findById(userId);
  let state;
  let failure;
  const response = {
    json(value) { state = value; return this; },
    status(status) {
      return { json: value => { failure = Object.assign(new Error(value?.error?.message || 'The pre-hire portal is unavailable.'), { status }); } };
    }
  };
  await getPortal({ portalUser: user, hireAgencyId: agencyId, params: {}, protocol: 'https', get: () => 'localhost' }, response, (e) => { failure = e; });
  if (failure) throw failure;
  return state;
}

export const portalComplete = async (req, res, next) => {
  try {
    const state = await portalStateForUser(req.portalUser.id);
    if (state.candidate.status === 'ONBOARDING') {
      if (!state.journey?.onboardingCompletedAt && !state.progress.allDone) return res.status(400).json({ error: { code: 'TASKS_INCOMPLETE', message: 'Complete all required onboarding steps before submitting.' } });
      if (hireModeRequiresPortalPassword(state.hireAccountMode) && !state.candidate.passwordFinalized) {
        return res.status(400).json({ error: { message: 'Set your password before submitting onboarding.' } });
      }
      const journey = await completeOnboarding(req.portalUser.id, requiredSubmissionKeys(state.workflow.steps.onboarding, !!state.candidate.workEmail));
      return res.json({ ok: true, journey, advancedTo: 'ONBOARDING', message: state.progress.awaitingSupervisor ? 'Your part is complete and submitted. Awaiting supervisor signature before final approval. Recorded time was submitted to payroll.' : 'Onboarding submitted. People Operations will review and activate your account. Recorded time was submitted to payroll.' });
    }
    const {completePrehireForReview}=await import('../services/hirePrehireCompletion.service.js');
    res.json(await completePrehireForReview({userId:req.portalUser.id}));
  } catch (e) { next(e); }
};

export const portalActivity = async (req, res, next) => {
  try { res.json(await recordOnboardingActivity(req.portalUser.id, req.body || {})); }
  catch (e) { next(e); }
};

// ─── Helpers ─────────────────────────────────────────────────────────────────

async function ensureTaskOwnership(taskId, userId) {
  const [rows] = await pool.execute(
    'SELECT id FROM tasks WHERE id = ? AND assigned_to_user_id = ?',
    [taskId, userId]
  );
  if (!rows.length) {
    const err = new Error('Task not found or does not belong to you.');
    err.status = 404;
    throw err;
  }
}

function parseJson(v) {
  if (!v) return {};
  try { return typeof v === 'string' ? JSON.parse(v) : (v || {}); }
  catch { return {}; }
}

async function maybeAdvanceCandidateStatus(userId) {
  // Individual saves update progress. Only the explicit submission closes the process.
  setImmediate(() => syncLifecycleItems(userId).catch(() => {}));
}

export async function advanceCandidateStatus(userId,actorUserId=null) {
  const user = await User.findById(userId);
  if (!user) return;

  // Only advance if still in a pre-hire portal status
  if (user.status !== 'PENDING_SETUP' && user.status !== 'PREHIRE_OPEN') return;

  const targetStatus = 'PREHIRE_REVIEW';
  await User.updateStatus(userId, targetStatus, actorUserId,{source:actorUserId?'staff_prehire_review':'prehire_portal_submission'});

  // Sync lifecycle tab so status-based items reflect the completion
  setImmediate(() => syncLifecycleItems(userId).catch(() => {}));

  // Notify staff — create a system task for any admin in the agency
  try {
    const [agencyRows] = await pool.execute(
      `SELECT agency_id FROM user_agencies WHERE user_id = ? LIMIT 1`,
      [userId]
    );
    const agencyId = agencyRows[0]?.agency_id;

    if (agencyId) {
      await pool.execute(
        `INSERT INTO tasks (
          task_type, title, description,
          assigned_to_role, assigned_to_agency_id,
          reference_id, metadata, status
        ) VALUES (
          'notification',
          ?,
          ?,
          'admin', ?,
          ?, ?, 'pending'
        )`,
        [
          `Pre-hire review needed: ${user.first_name} ${user.last_name}`,
          `${user.first_name} ${user.last_name} has completed all pre-hire items and is ready for review.`,
          agencyId,
          userId,
          JSON.stringify({ type: 'prehire_complete', candidateUserId: userId })
        ]
      );

      // Staff emails now use the saved reviewer settings and future-only outbox
      // queued by closePrehire. Retain this review task without a duplicate email.
    }
  } catch (e) {
    console.error('[prehirePortal] Staff notification task creation failed:', e);
  }
}

// ─── POST /api/prehire-portal/:token/tasks/:taskId/complete-form ─────────────
// Marks an intake_form task as completed after the candidate fills out the form.
export const completeIntakeFormTask = async (req, res, next) => {
  try {
    const { id: userId } = req.portalUser;
    const taskId = parseInt(req.params.taskId, 10);
    if (!taskId) return res.status(400).json({ error: { message: 'Invalid task ID.' } });

    const [rows] = await pool.execute(
      `SELECT id, task_type, assigned_to_user_id, status, metadata
       FROM tasks WHERE id = ? AND assigned_to_user_id = ? LIMIT 1`,
      [taskId, userId]
    );
    const task = rows[0];
    if (!task) return res.status(404).json({ error: { message: 'Task not found.' } });
    if (!['intake_form', 'custom'].includes(task.task_type)) {
      return res.status(400).json({ error: { message: 'Complete training inside the assigned module.' } });
    }
    if (task.status === 'completed') {
      return res.json({ ok: true, already: true });
    }

    await pool.execute(
      `UPDATE tasks SET status = 'completed', completed_at = NOW() WHERE id = ?`,
      [taskId]
    );

    const checklistItemId = parseJson(task.metadata).checklistItemId;
    if (task.task_type === 'custom' && checklistItemId) {
      const UserChecklistAssignment = (await import('../models/UserChecklistAssignment.model.js')).default;
      await UserChecklistAssignment.markComplete(userId, checklistItemId);
    }

    await maybeAdvanceCandidateStatus(userId);

    // Trigger search index rebuild asynchronously so the new form data is searchable
    setImmediate(async () => {
      try {
        const [agRows] = await pool.execute(
          `SELECT agency_id FROM user_agencies WHERE user_id = ? LIMIT 1`,
          [userId]
        );
        const agencyId = agRows[0]?.agency_id;
        if (agencyId) {
          const { default: ProviderSearchIndex } = await import('../models/ProviderSearchIndex.model.js');
          await ProviderSearchIndex.upsertForUserInAgency({ userId, agencyId });
        }
      } catch { /* non-fatal */ }
    });

    res.json({ ok: true });
  } catch (e) { next(e); }
};

// ─── GET /api/prehire-portal/:token/messages ─────────────────────────────────
export const listPortalMessages = async (req, res, next) => {
  try {
    const { id: userId } = req.portalUser;
    const messages = await HiringNote.listPortalMessages(userId);
    res.json({
      messages: messages.map((m) => ({
        id: m.id,
        message: m.message,
        createdAt: m.created_at,
        isCandidate: m.author_user_id === userId,
        authorName: m.author_user_id === userId
          ? null
          : `${m.author_first_name || ''} ${m.author_last_name || ''}`.trim() || 'People Operations'
      }))
    });
  } catch (e) { next(e); }
};

// ─── POST /api/prehire-portal/:token/messages ────────────────────────────────
export const sendPortalMessage = async (req, res, next) => {
  try {
    const { id: userId } = req.portalUser;
    const message = String(req.body?.message || '').trim();
    if (!message) return res.status(400).json({ error: { message: 'message is required' } });

    const note = await HiringNote.create({
      candidateUserId: userId,
      authorUserId: userId,
      message,
      isPortalMessage: true
    });

    setImmediate(async () => {
      try {
        const { syncCandidatePortalMessageToTicket } = await import('../services/prehirePortalChatTicket.service.js');
        const name = `${req.portalUser.first_name || ''} ${req.portalUser.last_name || ''}`.trim();
        await syncCandidatePortalMessageToTicket({
          candidateUserId: userId,
          candidateName: name,
          message
        });
      } catch (err) {
        console.warn('[sendPortalMessage] ticket sync failed:', err?.message);
      }
    });

    res.status(201).json({
      id: note.id,
      message: note.message,
      createdAt: note.created_at,
      isCandidate: true,
      authorName: null
    });
  } catch (e) { next(e); }
};

// ─── Token-scoped module / employee-info form ────────────────────────────────

export async function assertPortalModuleAssigned(userId, moduleId) {
  const mid = Number(moduleId);
  if (!Number.isInteger(mid) || mid < 1) {
    const err = new Error('Invalid module ID.');
    err.status = 400;
    throw err;
  }
  const user = await User.findById(userId);
  const tasks = (await journeyTasks(userId, user?.status)).filter((t) => t.taskType === 'training' && Number(t.referenceId) === mid);
  const currentPhase = user?.status === 'ONBOARDING' ? 'onboarding' : 'pre_hire';
  const task = tasks.find((t) => t.phase === currentPhase) || tasks.find((t) => t.status === 'completed');
  if (!task) throw Object.assign(new Error('This training is not assigned to your current process.'), { status: 403 });
  return { moduleId: mid, taskId: Number(task.id), taskStatus: task.status };
}

export const getPortalModule = async (req, res, next) => {
  try {
    const { id: userId } = req.portalUser;
    const { moduleId, taskStatus } = await assertPortalModuleAssigned(userId, req.params.moduleId);
    const Module = (await import('../models/Module.model.js')).default;
    const module = await Module.findById(moduleId);
    if (!module) return res.status(404).json({ error: { message: 'Module not found.' } });
    const UserProgress = (await import('../models/UserProgress.model.js')).default;
    res.json({ ...module, portalTaskStatus: taskStatus, progress: await UserProgress.findByUserAndModule(userId, moduleId) });
  } catch (e) {
    if (e?.status) return res.status(e.status).json({ error: { message: e.message } });
    next(e);
  }
};

export const getPortalModuleContent = async (req, res, next) => {
  try {
    const { id: userId } = req.portalUser;
    const { moduleId } = await assertPortalModuleAssigned(userId, req.params.moduleId);
    const ModuleContent = (await import('../models/ModuleContent.model.js')).default;
    const content = await ModuleContent.findByModuleId(moduleId);
    res.json(content || []);
  } catch (e) {
    if (e?.status) return res.status(e.status).json({ error: { message: e.message } });
    next(e);
  }
};

export const getPortalModuleFormDefinition = async (req, res, next) => {
  try {
    const { id: userId } = req.portalUser;
    const { moduleId } = await assertPortalModuleAssigned(userId, req.params.moduleId);
    // Reuse authenticated form definition logic with portal user as req.user
    req.user = { id: userId, role: req.portalUser.role };
    req.params.moduleId = String(moduleId);
    const { getModuleFormDefinition } = await import('./moduleForm.controller.js');
    return getModuleFormDefinition(req, res, next);
  } catch (e) {
    if (e?.status) return res.status(e.status).json({ error: { message: e.message } });
    next(e);
  }
};

export const submitPortalModuleForm = async (req, res, next) => {
  try {
    const { id: userId } = req.portalUser;
    const { moduleId } = await assertPortalModuleAssigned(userId, req.params.moduleId);
    req.user = { id: userId, role: req.portalUser.role };
    req.params.moduleId = String(moduleId);
    const { portalModuleForms } = await import('../services/portalTraining.service.js');
    const { fields } = await portalModuleForms(userId, moduleId);
    const allowed = new Set(fields.map((f) => Number(f.id)));
    if (!Array.isArray(req.body?.values) || req.body.values.some((v) => !allowed.has(Number(v?.fieldDefinitionId)))) {
      return res.status(400).json({ error: { message: 'Submit only fields belonging to this questionnaire.' } });
    }
    const { submitModuleForm } = await import('./moduleForm.controller.js');
    return submitModuleForm(req, res, next);
  } catch (e) {
    if (e?.status) return res.status(e.status).json({ error: { message: e.message } });
    next(e);
  }
};

export const uploadPortalModuleFormFile = async (req, res, next) => {
  try {
    const { id: userId } = req.portalUser;
    const { moduleId } = await assertPortalModuleAssigned(userId, req.params.moduleId);
    req.user = { id: userId, role: req.portalUser.role };
    req.params.moduleId = String(moduleId);
    const { uploadModuleFormFile } = await import('./moduleForm.controller.js');
    // uploadModuleFormFile is an array middleware [multer, handler]
    if (Array.isArray(uploadModuleFormFile)) {
      let i = 0;
      const run = (err) => {
        if (err) return next(err);
        const mw = uploadModuleFormFile[i++];
        if (!mw) return;
        return mw(req, res, run);
      };
      return run();
    }
    return uploadModuleFormFile(req, res, next);
  } catch (e) {
    if (e?.status) return res.status(e.status).json({ error: { message: e.message } });
    next(e);
  }
};

export const startPortalModule = async (req, res, next) => {
  try {
    const { id: userId } = req.portalUser;
    const { moduleId, taskId } = await assertPortalModuleAssigned(userId, req.params.moduleId);
    const UserProgress = (await import('../models/UserProgress.model.js')).default;
    const progress = await UserProgress.createOrUpdate(userId, moduleId, { status: 'in_progress' });
    try {
      await pool.execute(
        `UPDATE tasks SET status = 'in_progress' WHERE id = ? AND status = 'pending'`,
        [taskId]
      );
    } catch { /* non-fatal */ }
    res.json(progress);
  } catch (e) {
    if (e?.status) return res.status(e.status).json({ error: { message: e.message } });
    next(e);
  }
};

export const completePortalModule = async (req, res, next) => {
  try {
    const { id: userId } = req.portalUser;
    const { moduleId, taskId } = await assertPortalModuleAssigned(userId, req.params.moduleId);
    const UserProgress = (await import('../models/UserProgress.model.js')).default;
    const Task = (await import('../models/Task.model.js')).default;

    const { validatePortalModuleCompletion } = await import('../services/portalTraining.service.js');
    await validatePortalModuleCompletion(userId, moduleId);
    const progress = await UserProgress.createOrUpdate(userId, moduleId, { status: 'completed' });
    try {
      await Task.markComplete(taskId, userId);
    } catch (taskErr) {
      console.error('[prehirePortal] mark training task complete failed:', taskErr);
      await pool.execute(
        `UPDATE tasks SET status = 'completed', completed_at = NOW() WHERE id = ? AND status IN ('pending','in_progress','waiting')`,
        [taskId]
      );
    }

    await maybeAdvanceCandidateStatus(userId);

    const token = String(req.params.token || '');
    const portalPath = token ? `/pre-hire/${token}` : null;
    res.json({
      ok: true,
      progress,
      portalPath,
      portalLink: hirePortalUrl(token),
      message: 'Form completed. You can return to your portal anytime with your personal link.'
    });
  } catch (e) {
    if (e?.status) return res.status(e.status).json({ error: { message: e.message } });
    next(e);
  }
};

// ─── Credential packet (onboarding accounts & access) ─────────────────────────

export const getPortalCredentialPacket = async (req, res, next) => {
  try {
    const { getCredentialPacketForPortal } = await import('../services/onboardingCredentialPacket.service.js');
    const packet = await getCredentialPacketForPortal(req.portalUser.id);
    res.json({ credentialPacket: packet });
  } catch (e) { next(e); }
};

export const confirmPortalCredentialIdentity = async (req, res, next) => {
  try {
    const { confirmPortalIdentity } = await import('../services/onboardingCredentialPacket.service.js');
    const packet = await confirmPortalIdentity(req.portalUser.id, {
      legalFirstName: req.body?.legalFirstName ?? req.body?.firstName,
      legalLastName: req.body?.legalLastName ?? req.body?.lastName,
      personalPhone: req.body?.personalPhone ?? req.body?.phone
    });
    res.json({ ok: true, credentialPacket: packet });
  } catch (e) {
    if (e?.status) return res.status(e.status).json({ error: { message: e.message } });
    next(e);
  }
};

export const acknowledgePortalCredentialAccounts = async (req, res, next) => {
  try {
    const { acknowledgePortalAccounts } = await import('../services/onboardingCredentialPacket.service.js');
    res.json({ ok: true, credentialPacket: await acknowledgePortalAccounts(req.portalUser.id) });
  } catch (e) {
    if (e?.status) return res.status(e.status).json({ error: { message: e.message } });
    next(e);
  }
};

export const acknowledgePortalCredentialSystem = async (req, res, next) => {
  try {
    const { acknowledgePortalSystem } = await import('../services/onboardingCredentialPacket.service.js');
    const systemKey = req.params.systemKey || req.body?.systemKey;
    const packet = await acknowledgePortalSystem(req.portalUser.id, systemKey);
    res.json({ ok: true, credentialPacket: packet });
  } catch (e) {
    if (e?.status) return res.status(e.status).json({ error: { message: e.message } });
    next(e);
  }
};

export const revealPortalCredentialTempPassword = async (req, res, next) => {
  try {
    const { revealPortalTempPassword } = await import('../services/onboardingCredentialPacket.service.js');
    const systemKey = req.params.systemKey || req.body?.systemKey;
    const result = await revealPortalTempPassword(req.portalUser.id, systemKey);
    res.json(result);
  } catch (e) {
    if (e?.status) return res.status(e.status).json({ error: { message: e.message } });
    next(e);
  }
};

async function loadPortalAgency(userId) {
  const [agRows] = await pool.execute(
    `SELECT a.*
     FROM agencies a
     JOIN user_agencies ua ON ua.agency_id = a.id
     WHERE ua.user_id = ?
     LIMIT 1`,
    [userId]
  );
  return agRows[0] || null;
}

// ─── Hire Group account setup (group_password mode) ──────────────────────────

export const getPortalAccountSuggestions = async (req, res, next) => {
  try {
    const user = await User.findById(req.portalUser.id);
    if (!user) return res.status(404).json({ error: { message: 'User not found.' } });
    const agency = await loadPortalAgency(user.id);
    if (!agency) return res.status(400).json({ error: { message: 'No organization found.' } });
    const {
      isGroupPasswordHireMode,
      suggestHireWorkEmails
    } = await import('../services/hireGroupAccount.service.js');
    if (!['PENDING_SETUP','PREHIRE_OPEN','PREHIRE_REVIEW','ONBOARDING'].includes(user.status)) return res.json({ enabled: false, suggestions: [] });
    const result = await suggestHireWorkEmails({ user, agency });
    res.json({ enabled: true, ...result });
  } catch (e) { next(e); }
};

export const checkPortalAccountEmail = async (req, res, next) => {
  try {
    const email = req.body?.email || req.query?.email;
    const agency = await loadPortalAgency(req.portalUser.id);
    if (!agency) return res.status(400).json({ error: { message: 'No organization found.' } });
    const { checkHireWorkEmailAvailability } = await import('../services/hireGroupAccount.service.js');
    const result = await checkHireWorkEmailAvailability({
      email,
      userId: req.portalUser.id,
      agency
    });
    res.json(result);
  } catch (e) { next(e); }
};

export const provisionPortalAccount = async (req, res, next) => {
  try {
    const workEmail = req.body?.workEmail || req.body?.email;
    const user = await User.findById(req.portalUser.id);
    if (!user) return res.status(404).json({ error: { message: 'User not found.' } });
    if (!['PENDING_SETUP','PREHIRE_OPEN','PREHIRE_REVIEW','ONBOARDING'].includes(user.status)) return res.status(403).json({error:{message:'Work username selection is available during pre-hire and onboarding only.'}});
    if((await getJourney(user.id))?.onboardingCompletedAt)return res.status(409).json({error:{message:'Onboarding is submitted. Contact People Operations to correct the work username.'}});
    const agency = await loadPortalAgency(user.id);
    if (!agency) return res.status(400).json({ error: { message: 'No organization found.' } });
    if(hireAccountModeForUser(agency,user)==='app_only')return res.status(400).json({error:{message:'Save this app username through the work-username form. No external account is provisioned.'}});
    const { provisionHireGroupUsername } = await import('../services/hireGroupAccount.service.js');
    // Provisioning validates the agency domain and current availability for both suggested and custom addresses.
    const result = await provisionHireGroupUsername({
      user,
      agency,
      workEmail
    });
    // Move PENDING_SETUP → PREHIRE_OPEN so docs/tasks become the focus
    if (String(user.status || '').toUpperCase() === 'PENDING_SETUP') {
      try {
        await User.updateStatus(user.id, 'PREHIRE_OPEN', user.id);
      } catch {
        /* ignore */
      }
    }
    res.json({ ok: true, ...result });
  } catch (e) {
    if (e?.code === 'EMAIL_UNAVAILABLE' || e?.code === 'USERNAME_ALREADY_SET') {
      return res.status(409).json({ error: { message: e.message, details: e.details } });
    }
    if (e?.code === 'PERSONAL_EMAIL_REQUIRED') {
      return res.status(400).json({ error: { message: e.message } });
    }
    if (e?.message) {
      return res.status(e.status || 400).json({ error: { message: e.message, code: e.code || null, retryAt: e.retryAt || null } });
    }
    next(e);
  }
};

/**
 * Prepare login credentials; staff activates the employee after onboarding submission.
 */
export const setPortalAccountPassword = async (req, res, next) => {
  try {
    const password = req.body?.password;
    const confirmPassword = req.body?.confirmPassword;
    if (confirmPassword != null && String(confirmPassword) !== String(password || '')) {
      return res.status(400).json({ error: { message: 'Passwords do not match.' } });
    }

    const user = await User.findById(req.portalUser.id);
    if (!user) return res.status(404).json({ error: { message: 'User not found.' } });
    const agency = await loadPortalAgency(user.id);
    if (!agency) return res.status(400).json({ error: { message: 'No organization found.' } });

    const {
      isGroupPasswordHireMode,
      hasHireGroupPasswordFinalized,
      finalizeHireGroupPassword
    } = await import('../services/hireGroupAccount.service.js');
    const mode=hireAccountModeForUser(agency,user);
    if (!hireModeRequiresPortalPassword(mode)) {
      return res.status(400).json({ error: { message: 'Password finalization is not enabled for this organization.' } });
    }
    if (hasHireGroupPasswordFinalized(user) && user.password_hash) {
      return res.status(400).json({ error: { message: 'Password is already set.' } });
    }
    if (!user.work_email) {
      return res.status(400).json({ error: { message: 'Choose your work username during pre-hire first.' } });
    }

    const status = String(user.status || '').toUpperCase();
    if (status !== 'ONBOARDING') {
      return res.status(400).json({
        error: { message: 'Password can only be set after People Operations starts onboarding.' }
      });
    }

    const result = mode==='app_only'
      ? await (await import('../services/hireAppAccount.service.js')).finalizeAppHirePassword({user,agency,password})
      : await finalizeHireGroupPassword({ user, agency, password });

    res.json({
      ok: true,
      ...result,
      status: 'ONBOARDING',
      portalTokenExpired: false
    });
  } catch (e) {
    if (e?.code === 'PASSWORD_ALREADY_SET' || e?.code === 'USERNAME_REQUIRED' || e?.code === 'PERSONAL_EMAIL_REQUIRED') {
      return res.status(400).json({ error: { message: e.message } });
    }
    if (e?.message) {
      return res.status(400).json({ error: { message: e.message } });
    }
    next(e);
  }
};

// ─── Submissions + resources ─────────────────────────────────────────────────

export const getPortalSubmissions = async (req, res, next) => {
  try {
    const userId = req.portalUser.id;
    const user = await User.findById(userId);
    let hiringProfile = null;
    try {
      const [hRows] = await pool.execute(
        `SELECT * FROM hiring_profiles WHERE candidate_user_id = ? LIMIT 1`,
        [userId]
      );
      hiringProfile = hRows[0] || null;
    } catch { /* ignore */ }

    let adminDocs = [];
    try {
      const [docs] = await pool.execute(
        `SELECT id, title, doc_type, storage_path, original_name, mime_type, created_at, created_by_user_id
         FROM user_admin_docs
         WHERE user_id = ?
         ORDER BY created_at DESC
         `,
        [userId]
      );
      adminDocs = (docs || [])
        .filter((d) => isCandidateSubmissionAdminDoc(d, userId))
        .map((d) => ({
          id: d.id,
          title: d.title || d.doc_type || 'Uploaded file',
          category: d.doc_type || null,
          createdAt: d.created_at,
          hasFile: !!d.storage_path,
          fileUrl: d.storage_path ? (req.hireLibraryContext ? `/onboarding-packages/my-record/files/${d.id}` : `/prehire-portal/${req.params.token}/submissions/files/${d.id}`) : null
        }));
    } catch { /* ignore */ }

    const [signedRows] = await pool.execute(
      `SELECT t.id, t.title, t.status, t.document_action_type, t.completed_at, t.created_at, t.metadata,
              EXISTS(SELECT 1 FROM signed_documents s WHERE s.task_id = t.id AND s.user_id = t.assigned_to_user_id AND s.signed_pdf_path IS NOT NULL) AS signed
       FROM tasks t
       WHERE t.assigned_to_user_id = ?
         AND t.task_type = 'document'
         AND (t.document_action_type IS NULL OR t.document_action_type != 'countersignature')
         AND t.status = 'completed'
       ORDER BY COALESCE(t.completed_at, t.created_at) DESC`, [userId]
    );
    const hireRecord = await getJourney(userId);
    const agency = await loadPortalAgency(userId);
    const files = hireRecord?.prehire?.files || (agency ? await listPrehireReceiptFiles(userId, agency.id) : []);
    const completedDocuments = signedRows.map(task => ({
      id: task.id, title: task.title, actionType: task.document_action_type, completedAt: task.completed_at || task.created_at,
      phase: taskPhase(task, user?.status), employmentAgreement: isEmploymentContract(task.metadata),
      signedFileUrl: Number(task.signed) ? (req.hireLibraryContext ? `/onboarding-packages/my-record/tasks/${task.id}/signed-file` : `/prehire-portal/${req.params.token}/tasks/${task.id}/signed-file`) : null
    }));

    let applications = [];
    try {
      const [appRows] = await pool.execute(
        `SELECT id, form_type, submitted_at, created_at, public_key
         FROM intake_submissions
         WHERE guardian_user_id = ?
         ORDER BY COALESCE(submitted_at, created_at) DESC
         LIMIT 10`,
        [userId]
      );
      applications = appRows || [];
    } catch { /* ignore */ }

    res.json({
      candidate: {
        firstName: user?.first_name,
        lastName: user?.last_name,
        personalEmail: user?.personal_email || user?.email,
        workEmail: user?.work_email || null
      },
      hiringProfile: hiringProfile
        ? {
            appliedRole: hiringProfile.applied_role,
            stage: hiringProfile.stage,
            coverLetter: hiringProfile.cover_letter_text || hiringProfile.cover_letter || null,
            source: hiringProfile.source || null
          }
        : null,
      uploadedMaterials: adminDocs,
      completedDocuments,
      employmentAgreement: completedDocuments.find(doc => doc.employmentAgreement && doc.signedFileUrl) || null,
      prehireFiles: files.map(doc => ({ ...doc, fileUrl: req.hireLibraryContext
        ? `/onboarding-packages/my-record/files/${doc.id}` : `/prehire-portal/${req.params.token}/submissions/files/${doc.id}` })),
      journey: hireRecord,
      inlineSubmissions: await portalStepSubmissions(userId),
      applications: applications.map((a) => ({
        id: a.id,
        formType: a.form_type,
        submittedAt: a.submitted_at || a.created_at
      }))
    });
  } catch (e) { next(e); }
};

export const submitPortalBackgroundCheck = async (req, res, next) => {
  try {
    const userId = req.portalUser.id;
    const agency = await loadPortalAgency(userId);
    if (!agency) return res.status(404).json({ error: { message: 'Organization not found.' } });
    const { prepareBackgroundCheckAuthorization, saveBackgroundCheckAuthorization, getBackgroundCheckAuthorizationSummary } = await import('../services/backgroundCheckAuthorization.service.js');
    const { persistHireProfileFields } = await import('../services/hirePortalWorkflow.service.js');
    const { BACKGROUND_PROFILE_FIELDS } = await import('../utils/hirePortalWorkflow.js');
    const user = await User.findById(userId);
    const prepared = prepareBackgroundCheckAuthorization({
      payload: req.body || {},
      signerName: `${user?.first_name || ''} ${user?.last_name || ''}`.trim()
    });
    const { summary } = prepared;
    await savePrehireSignedReceipt({
      userId, agencyId: agency.id, itemKey: 'background_check',
      title: 'Authorization for Background Check', docType: 'background_check_authorization',
      body: `Authorization signed. SSN ${summary.ssnMasked}. DL ${summary.dlMasked}.\n${buildBackgroundCheckLegalCopy(agency, { legalName: summary.signerName }).paragraphs.join('\n\n')}`,
      signerName: summary.signerName, signatureData: req.body?.signatureData,
      beforeRetain: async db => {
        await saveBackgroundCheckAuthorization({ userId, agencyId: agency.id, prepared }, db);
        await persistHireProfileFields(db, userId, agency.id, BACKGROUND_PROFILE_FIELDS, prepared.profile);
        if (prepared.homeAddress) {
          const { street, line2, city, state, postalCode } = prepared.homeAddress;
          await db.execute(`UPDATE users SET home_street_address = ?, home_address_line2 = ?, home_city = ?, home_state = ?, home_postal_code = ? WHERE id = ?`,
            [street, line2 || null, city, state, postalCode, userId]);
        }
      }
    });
    res.json({ ok: true, ...await getBackgroundCheckAuthorizationSummary(userId, agency.id) });
  } catch (e) {
    if (e?.status) return res.status(e.status).json({ error: { message: e.message } });
    next(e);
  }
};

export const recordPortalHandbookOpen = async (req, res, next) => {
  try {
    const userId = req.portalUser.id;
    const agency = await loadPortalAgency(userId);
    if (!agency) return res.status(404).json({ error: { message: 'Organization not found.' } });
    const linkKey = String(req.body?.linkKey || 'full').trim().slice(0, 80) || 'full';
    await pool.execute(
      `INSERT INTO hiring_handbook_link_opens (user_id, agency_id, link_key) VALUES (?, ?, ?)`,
      [userId, agency.id, linkKey]
    );
    // Opening a reference is an analytics event, never a pre-hire completion.
    res.json({ ok: true });
  } catch (e) {
    if (e?.code === 'ER_NO_SUCH_TABLE') return res.json({ ok: true });
    next(e);
  }
};

export const completePortalChecklistItem = async (req, res) => res.status(409).json({ error: {
  message: 'Complete this item through its assigned form, document or checklist task.'
} });

export const acknowledgePortalJobDescription = async (req, res, next) => {
  try {
    const userId = req.portalUser.id;
    const agency = await loadPortalAgency(userId);
    if (!agency) return res.status(404).json({ error: { message: 'Organization not found.' } });
    const signature = String(req.body?.signatureData || req.body?.signerName || '').trim();
    if (!signature) return res.status(400).json({ error: { message: 'Signature is required.' } });
    const user = await User.findById(userId);
    const signerName = String(req.body?.signerName || `${user?.first_name || ''} ${user?.last_name || ''}`).trim();

    let snapshotTitle = 'Job description';
    let snapshotBody = '';
    try {
      const [hpRows] = await pool.execute(
        `SELECT job_description_id FROM hiring_profiles WHERE candidate_user_id = ? LIMIT 1`,
        [userId]
      );
      let jdId = Number(hpRows?.[0]?.job_description_id || 0) || null;
      if (!jdId) {
        jdId = await resolveJobDescriptionIdForCandidate({
          userId,
          agencyId: agency.id,
          hiringProfile: hpRows?.[0] || null
        });
      }
      if (jdId) {
        const [jdRows] = await pool.execute(
          `SELECT id, title, description_text, description_sections_json, schedule_text
           FROM hiring_job_descriptions WHERE id = ? AND agency_id = ? LIMIT 1`,
          [jdId, agency.id]
        );
        const packet = await portalPacket(userId, agency.id);
        const jd = packet.jobDescription ? { id: packet.jobDescription.id, title: packet.jobDescription.title,
          description_text: packet.jobDescription.descriptionText, description_sections_json: packet.jobDescription.descriptionSections,
          schedule_text: packet.jobDescription.scheduleText } : jdRows?.[0];
        if (jd) {
          snapshotTitle = String(jd.title || 'Job description').trim() || 'Job description';
          const sections = sanitizeJobDescriptionSections(jd.description_sections_json);
          const parts = [
            `Job: ${snapshotTitle}`,
            jd.schedule_text ? `Schedule: ${jd.schedule_text}` : '',
            '',
            String(jd.description_text || '').trim()
          ];
          if (sections?.aboutTheRole) {
            parts.push('', 'About the role:', sections.aboutTheRole);
          }
          if (Array.isArray(sections?.responsibilities) && sections.responsibilities.length) {
            parts.push('', 'Responsibilities:');
            for (const item of sections.responsibilities) parts.push(`• ${item}`);
          }
          if (Array.isArray(sections?.qualifications) && sections.qualifications.length) {
            parts.push('', 'Qualifications:');
            for (const item of sections.qualifications) parts.push(`• ${item}`);
          }
          if (Array.isArray(sections?.benefits) && sections.benefits.length) {
            parts.push('', 'Benefits:');
            for (const item of sections.benefits) parts.push(`• ${item}`);
          }
          snapshotBody = parts.filter((line, i, arr) => !(line === '' && arr[i - 1] === '')).join('\n').trim();
        }
      }
    } catch { /* best-effort snapshot */ }

    const noteText = [
      `Signed by ${signerName}.`,
      `Signed at ${new Date().toISOString()}.`,
      'Candidate acknowledged the role expectations for this job posting.',
      '',
      '--- Job description snapshot ---',
      snapshotBody || '(No job description text was available at signing time.)'
    ].join('\n').slice(0, 600000);

    if (!snapshotBody) return res.status(400).json({ error: { message: 'People Operations must attach the job description before you can sign it.' } });
    await savePrehireSignedReceipt({ userId, agencyId: agency.id, itemKey: 'job_description_ack',
      title: `Job description acknowledgement — ${snapshotTitle}`, docType: 'job_description_acknowledgement',
      body: noteText, signerName, signatureData: signature });
    res.json({ ok: true, signed: true, signerName });
  } catch (e) { next(e); }
};

async function findPortalPrehireDocForUser(userId, docId) {
  const agency = await loadPortalAgency(userId);
  if (!agency) return { agency: null, doc: null };
  const [hpRows] = await pool.execute(
    `SELECT job_description_id FROM hiring_profiles WHERE candidate_user_id = ? LIMIT 1`,
    [userId]
  );
  const hiringProfile = hpRows?.[0] || null;
  let jobConfig = null;
  const jobDescriptionId = await resolveJobDescriptionIdForCandidate({
    userId,
    agencyId: agency.id,
    hiringProfile
  });
  if (jobDescriptionId) {
    const [jdRows] = await pool.execute(
      `SELECT prehire_config_json FROM hiring_job_descriptions WHERE id = ? LIMIT 1`,
      [jobDescriptionId]
    );
    jobConfig = jdRows?.[0]?.prehire_config_json || null;
  }
  let agencyDefaults = [];
  try {
    const [sRows] = await pool.execute(`SELECT prehire_settings FROM agencies WHERE id = ? LIMIT 1`, [agency.id]);
    const raw = sRows[0]?.prehire_settings;
    const settings = typeof raw === 'string' ? JSON.parse(raw) : (raw || {});
    agencyDefaults = Array.isArray(settings.default_prehire_docs) ? settings.default_prehire_docs : [];
  } catch { /* ignore */ }
  const packet = await portalPacket(userId, agency.id);
  const docs = Array.isArray(packet.documents) ? packet.documents : mergePrehireDocuments(jobConfig, { documents: agencyDefaults }).documents;
  const doc = docs.find((d) => String(d.id) === String(docId)) || null;
  return { agency, doc };
}

export const viewPortalPrehireDocFile = async (req, res, next) => {
  try {
    const userId = req.portalUser.id;
    const docId = String(req.params.docId || '').trim();
    const { agency, doc } = await findPortalPrehireDocForUser(userId, docId);
    if (!doc?.filePath && !doc?.bodyHtml) {
      return res.status(404).json({ error: { message: 'Document file not found.' } });
    }
    const StorageService = (await import('../services/storage.service.js')).default;
    const buf = doc.bodyHtml ? await (await import('../services/prehireAuthoredDocument.service.js')).renderPrehireAuthoredDocument(doc, agency.id) : await StorageService.readObject(doc.filePath);
    const mime = doc.bodyHtml ? 'application/pdf' : doc.mimeType || 'application/pdf';
    const fileName = doc.fileName || 'document.pdf';
    res.setHeader('Content-Type', mime);
    res.setHeader('Content-Disposition', `${req.query.download === "1" ? "attachment" : "inline"}; filename="${String(fileName).replace(/["\r\n]/g, '')}"`);
    res.setHeader('Cache-Control', 'private, max-age=60');
    return res.send(buf);
  } catch (e) { next(e); }
};

export const viewPortalSubmissionFile = async (req, res, next) => {
  try {
    const userId = req.portalUser.id;
    const docId = parseInt(req.params.docId, 10);
    if (!docId) return res.status(400).json({ error: { message: 'Invalid document.' } });
    const [rows] = await pool.execute(
      `SELECT id, storage_path, original_name, mime_type, doc_type, created_by_user_id
       FROM user_admin_docs WHERE id = ? AND user_id = ? LIMIT 1`,
      [docId, userId]
    );
    const doc = rows[0];
    if (!doc?.storage_path || (!isCandidateSubmissionAdminDoc(doc, userId) && doc.doc_type !== 'prehire_upload')) {
      return res.status(404).json({ error: { message: 'Document file not found.' } });
    }
    const { resolveOwnedAdminDocStoragePath } = await import('../utils/candidateApplicationFile.js');
    const storagePath = await resolveOwnedAdminDocStoragePath(doc, userId);
    const StorageService = (await import('../services/storage.service.js')).default;
    const buf = await StorageService.readObject(storagePath);
    res.setHeader('Content-Type', doc.mime_type || 'application/pdf');
    res.setHeader(
      'Content-Disposition',
      `inline; filename="${String(doc.original_name || 'document').replace(/"/g, '')}"`
    );
    res.setHeader('Cache-Control', 'private, max-age=60');
    return res.send(buf);
  } catch (e) { next(e); }
};

export const signPortalCompanyDocument = async (req, res, next) => {
  try {
    const userId = req.portalUser.id;
    const docId = String(req.params.docId || req.body?.docId || '').trim();
    const signature = String(req.body?.signatureData || '').trim();
    if (!signature) return res.status(400).json({ error: { message: 'Signature is required.' } });
    const { agency, doc } = await findPortalPrehireDocForUser(userId, docId);
    if (!agency) return res.status(404).json({ error: { message: 'Organization not found.' } });
    if (!doc || doc.kind !== 'company_document') {
      return res.status(404).json({ error: { message: 'Company document not found.' } });
    }
    const user = await User.findById(userId);
    const signerName = String(req.body?.signerName || `${user?.first_name || ''} ${user?.last_name || ''}`).trim();
    const itemKey = `prehire_doc_${doc.id}`.slice(0, 120);
    if (!doc.filePath && !doc.bodyHtml) return res.status(400).json({ error: { message: 'People Operations must attach the document before you can sign it.' } });
    await savePrehireSignedReceipt({ userId, agencyId: agency.id, itemKey,
      title: `${doc.title || 'Company document'} — signed acknowledgement`, docType: 'prehire_company_document_ack',
      body: `Pre-hire document: ${doc.title}. ${doc.instructions || ''}`, signerName, signatureData: signature,
      sourcePath: doc.bodyHtml ? null : doc.filePath, sourceName: doc.fileName,
      source: doc.bodyHtml ? await (await import('../services/prehireAuthoredDocument.service.js')).renderPrehireAuthoredDocument(doc, agency.id) : null,
      documentAnnotations: req.body?.documentAnnotations || [] });
    res.json({ ok: true, signed: true, signerName, itemKey });
  } catch (e) { next(e); }
};

export const uploadPortalPrehireDocument = async (req, res, next) => {
  try {
    const userId = req.portalUser.id;
    if (!req.file) return res.status(400).json({ error: { message: 'file upload is required' } });
    const title = String(req.body?.title || 'Pre-hire upload').trim().slice(0, 255) || 'Pre-hire upload';
    const docId = String(req.body?.docId || '').trim().slice(0, 80);
    const { agency, doc } = await findPortalPrehireDocForUser(userId, docId);
    let assignedUpload = doc?.kind === 'upload';
    if (!assignedUpload && /^admin_doc_\d+$/.test(docId)) {
      const [[source]] = await pool.execute("SELECT id FROM user_admin_docs WHERE id = ? AND user_id = ? AND doc_type = 'prehire_upload' AND (created_by_user_id IS NULL OR created_by_user_id != ?)", [Number(docId.replace('admin_doc_', '')), userId, userId]);
      assignedUpload = !!source;
    }
    if (!agency || !assignedUpload) return res.status(403).json({ error: { message: 'This upload is not part of your assigned packet.' } });
    if (req.file.size > 10 * 1024 * 1024) return res.status(400).json({ error: { message: 'Choose a file up to 10 MB.' } });
    const StorageService = (await import('../services/storage.service.js')).default;
    const originalName = req.file.originalname || 'document';
    const mimeType = req.file.mimetype || 'application/octet-stream';
    const uniqueSuffix = `${Date.now()}-${Math.round(Math.random() * 1e9)}`;
    const safeExt = originalName.includes('.') ? `.${originalName.split('.').pop()}` : '';
    const filename = `prehire-upload-${userId}-${uniqueSuffix}${safeExt}`;
    const db = await pool.getConnection();
    let documentId;
    try {
      await db.beginTransaction();
      const [[user]] = await db.execute('SELECT status FROM users WHERE id = ? FOR UPDATE', [userId]);
      const [[journey]] = await db.execute('SELECT prehire_completed_at FROM hire_journeys WHERE user_id = ?', [userId]);
      if (!['PROSPECTIVE', 'PENDING_SETUP', 'PREHIRE_OPEN'].includes(user?.status) || journey?.prehire_completed_at) {
        throw Object.assign(new Error('Your pre-hire submissions are closed. Contact People Operations for corrections.'), { status: 409 });
      }
      const storageResult = await StorageService.saveAdminDoc(req.file.buffer, filename, mimeType);
      const [created] = await db.execute(`INSERT INTO user_admin_docs
        (user_id, title, doc_type, note_text, storage_path, original_name, mime_type, created_by_user_id)
        VALUES (?, ?, 'prehire_upload', ?, ?, ?, ?, ?)`,
        [userId, title, `Pre-hire document ${docId}`, storageResult.relativePath, originalName, mimeType, userId]);
      documentId = created.insertId;
      await linkPrehireReceiptFile(db, { userId, agencyId: agency.id, itemKey: `doc:${docId}`, title, documentId });
      await db.commit();
    } catch (error) { await db.rollback(); throw error; }
    finally { db.release(); }

    res.status(201).json({ ok: true, id: documentId, title });
  } catch (e) {
    next(e);
  }
};

export const getPortalContractHandbookReference = async (req,res,next) => {
  try{const agencyId=await portalContractHandbookAgency(req.portalUser.id,req.query.versionId);res.set('Cache-Control','private, no-store');res.json({reference:await readContractHandbookReference({agencyId,slug:req.query.slug,versionId:req.query.versionId})});}catch(error){next(error)}
};

export const getPortalHandbook = async (req, res, next) => {
  try {
    res.set('Cache-Control', 'private, no-store');
    const agency = await loadPortalAgency(req.portalUser.id);
    if (!agency) return res.status(404).json({ error: { message: 'Organization not found.' } });
    const { recordHandbookView } = await import('../services/workplaceHandbook.service.js');
    const { getPortalHandbookEdition } = await import('../services/workplaceHandbookReference.service.js');
    const handbook = await getPortalHandbookEdition(agency.id, { referenceOnly: req.query?.reference === '1' });
    if (!handbook) {
      return res.json({ available: false, handbook: null });
    }
    try {
      if (handbook.version?.id) await recordHandbookView({
        agencyId: agency.id,
        userId: req.portalUser.id,
        versionId: handbook.version?.id || null
      });
    } catch { /* ignore */ }
    res.json(handbookResponseForReader({
      available: true,
      acknowledgeable: !!handbook.version?.id,
      analytics: handbook.version?.id ? { agencyId: agency.id, surface: req.portalUser.status === 'ONBOARDING' ? 'onboarding' : 'prehire' } : null,
      handbook: {
        ...handbook,
        title: handbook.document?.title || 'Workplace Handbook',
        sections: (handbook.sections || []).map((s) => ({ ...s, bodyHtml: s.body_html || s.content_html || s.body || '' }))
      }
    }));
  } catch (e) { next(e); }
};

export const answerPortalHandbook = async (req, res, next) => {
  try {
    const agency = await loadPortalAgency(req.portalUser.id);
    if (!agency) return res.status(404).json({ error: { message: 'Organization not found.' } });
    const answer = await answerPublishedHandbook(agency.id, req.body, req.portalUser.id, req.portalUser.status === 'ONBOARDING' ? 'onboarding' : 'prehire');
    res.set('Cache-Control', 'private, no-store');
    res.json(answer);
  } catch (error) { next(error); }
};

export const viewPortalSignedFile = async (req, res, next) => {
  try {
    const [[doc]] = await pool.execute(
      `SELECT sd.signed_pdf_path FROM signed_documents sd JOIN tasks t ON t.id = sd.task_id
       WHERE t.id = ? AND t.assigned_to_user_id = ? AND t.status = 'completed'
       AND (t.document_action_type IS NULL OR t.document_action_type != 'countersignature') LIMIT 1`,
      [Number(req.params.taskId), req.portalUser.id]);
    if (!doc?.signed_pdf_path) return res.status(404).json({ error: { message: 'A signed PDF is not available for this item.' } });
    const StorageService = (await import('../services/storage.service.js')).default;
    const bytes = await StorageService.readObject(doc.signed_pdf_path);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', 'inline; filename="signed-document.pdf"');
    res.setHeader('Cache-Control', 'private, no-store');
    res.send(bytes);
  } catch (e) { next(e); }
};


export const acknowledgePortalDocumentReceipt = async (req, res, next) => {
  try {
    if (req.body?.acknowledged !== true) return res.status(400).json({ error: { message: 'Confirm that you received this document.' } });
    const userId = req.portalUser.id;
    const { agency, doc } = await findPortalPrehireDocForUser(userId, String(req.params.docId || ''));
    if (!agency || doc?.kind !== 'receipt') return res.status(404).json({ error: { message: 'Receipt document not found.' } });
    if (!doc.filePath) return res.status(400).json({ error: { message: 'Your hiring team must attach this document first.' } });
    const user = await User.findById(userId);
    const recipientName = `${user.first_name || ''} ${user.last_name || ''}`.trim();
    const { savePrehireDocumentReceipt } = await import('../services/prehireSignedReceipt.service.js');
    const result = await savePrehireDocumentReceipt({ userId, agencyId: agency.id, doc, recipientName });
    res.json({ ok: true, acknowledged: true, ...result });
  } catch (e) { next(e); }
};
