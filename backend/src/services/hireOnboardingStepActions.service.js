import { createHash } from 'node:crypto';
import { PDFDocument } from 'pdf-lib';
import pool from '../config/database.js';
import StorageService from './storage.service.js';
import { isStaffAccount } from '../utils/staffEligibility.js';
import { authorizeHireEvidence } from './hireAgreementEvidence.service.js';
import { encryptGuardianIntake, decryptGuardianIntake } from './guardianIntakeEncryption.service.js';
import {
  ONBOARDING_ACTION_PREFIX,
  ONBOARDING_ACTION_HISTORY_TYPES,
  canActOnOnboardingStep,
  normalizeStepActionRecord
} from '../utils/hireOnboardingStepActions.js';

const fail = (status, message) => Object.assign(new Error(message), { status });

function validateReason(reason) {
  const note = String(reason || '').trim();
  if (note.length < 8 || note.length > 2000) {
    throw fail(400, 'Enter a reason between 8 and 2,000 characters.');
  }
  return note;
}

function validateStepKey(stepKey) {
  if (!/^[a-zA-Z0-9:_-]{1,64}$/.test(stepKey || '')) {
    throw fail(400, 'Choose a valid onboarding step.');
  }
  return stepKey;
}

async function validatePdfUpload(file) {
  if (
    !file?.buffer ||
    file.buffer.length > 10 * 1024 * 1024 ||
    file.mimetype !== 'application/pdf' ||
    !file.buffer.subarray(0, 1024).includes(Buffer.from('%PDF-'))
  ) {
    throw fail(400, 'Attach a readable PDF up to 10 MB.');
  }
  try {
    const pdf = await PDFDocument.load(file.buffer, { updateMetadata: false });
    if (!pdf.getPageCount()) throw new Error('empty');
  } catch {
    throw fail(400, 'The PDF could not be opened. Upload a readable copy.');
  }
  return createHash('sha256').update(file.buffer).digest('hex');
}

function parseSavedRecord(row, decrypt) {
  if (!row?.encrypted_value) return normalizeStepActionRecord(null);
  try {
    const payload = typeof row.encrypted_value === 'string' ? JSON.parse(row.encrypted_value) : row.encrypted_value;
    const raw = decrypt(payload);
    return normalizeStepActionRecord(typeof raw === 'string' ? JSON.parse(raw) : raw);
  } catch {
    return normalizeStepActionRecord(null);
  }
}

async function resolveOnboardingStepContext(input, d = {}) {
  await authorizeHireEvidence(input, d);
  const state = await (d.state || (async (id) => (await import('../controllers/prehirePortal.controller.js')).portalStateForUser(id)))(input.userId);
  if (Number(state?.agency?.id) !== Number(input.agencyId)) {
    throw fail(403, 'Select the employee’s onboarding company.');
  }
  return state;
}

export async function listOnboardingStepsForStaff(input, d = {}) {
  const state = await resolveOnboardingStepContext(input, d);
  const editable = state.candidate?.status === 'ONBOARDING' && !state.journey?.onboardingCompletedAt;
  const steps = (state.workflow?.steps?.onboarding || [])
    .filter((s) => s.key !== 'review')
    .map((s) => ({
      key: s.key,
      title: s.title,
      required: s.required !== false,
      complete: !!s.complete,
      actualComplete: s.actualComplete ?? !!s.complete,
      canAct: canActOnOnboardingStep(s),
      staffAction: s.staffAction || null,
      staffDecision: s.staffDecision || null,
      staffEvidence: s.staffEvidence || []
    }));
  return { editable, steps };
}

async function runStepMutation(input, action, d = {}) {
  await authorizeHireEvidence(input, d);
  const stepKey = validateStepKey(input.stepKey);
  const reason = validateReason(input.reason);
  const revoke = action === 'override_waive' && input.revoke === true;
  let sha256 = null;
  if (action === 'attach_evidence') {
    sha256 = await validatePdfUpload(input.file);
  }

  const encrypt = d.encrypt || encryptGuardianIntake;
  const decrypt = d.decrypt || decryptGuardianIntake;
  const db = await (d.db || pool).getConnection();
  let savedFile = null;
  let committed = false;

  try {
    await db.beginTransaction();
    const [[user]] = await db.execute(
      'SELECT id, role, status, is_active, is_archived FROM users WHERE id = ? FOR UPDATE',
      [input.userId]
    );
    const [[journey]] = await db.execute(
      'SELECT onboarding_completed_at FROM hire_journeys WHERE user_id = ?',
      [input.userId]
    );
    if (
      !user ||
      !isStaffAccount(user) ||
      Number(user.is_active) !== 1 ||
      Number(user.is_archived) === 1 ||
      user.status !== 'ONBOARDING' ||
      journey?.onboarding_completed_at
    ) {
      throw fail(409, 'This onboarding package is closed or not active. Completed records cannot be modified here.');
    }

    const state = await (d.state || (async (id) => (await import('../controllers/prehirePortal.controller.js')).portalStateForUser(id)))(input.userId);
    if (Number(state?.agency?.id) !== Number(input.agencyId)) {
      throw fail(403, 'Select the employee’s onboarding company.');
    }

    const step = (state.workflow?.steps?.onboarding || []).find((s) => s.key === stepKey);
    if (!step || !canActOnOnboardingStep(step)) {
      throw fail(400, 'This onboarding item cannot be updated with a staff step action.');
    }

    const [[actor]] = await db.execute('SELECT first_name, last_name FROM users WHERE id = ?', [input.actorUserId]);
    if (!actor) throw fail(403, 'Staff reviewer unavailable.');
    const actorName = `${actor.first_name || ''} ${actor.last_name || ''}`.trim();
    const at = new Date().toISOString();

    const submissionKey = ONBOARDING_ACTION_PREFIX + stepKey;
    const [[existingRow]] = await db.execute(
      "SELECT encrypted_value, completed_at FROM hire_portal_submissions WHERE user_id = ? AND phase = 'onboarding' AND step_key = ? FOR UPDATE",
      [input.userId, submissionKey]
    );
    const record = parseSavedRecord(existingRow, decrypt);

    if (revoke && (!record.decision || record.decision.action !== 'override_waive' || record.decision.active !== true)) {
      throw fail(409, 'No active waiver exists to revoke for this onboarding step.');
    }

    let evidenceEntry = null;
    if (action === 'attach_evidence') {
      savedFile = await (d.saveFile || StorageService.saveAdminDoc.bind(StorageService))(
        input.file.buffer,
        input.file.originalname || 'onboarding-evidence.pdf',
        'application/pdf'
      );
      const docMeta = {
        agencyId: Number(input.agencyId),
        stepKey,
        stepTitle: step.title,
        sha256,
        reason,
        uploaderUserId: Number(input.actorUserId),
        uploaderName: actorName,
        uploadedAt: at
      };
      const [doc] = await db.execute(
        `INSERT INTO user_admin_docs(user_id, title, doc_type, note_text, storage_path, original_name, mime_type, created_by_user_id)
         VALUES (?, ?, 'onboarding_step_evidence', ?, ?, ?, 'application/pdf', ?)`,
        [
          input.userId,
          `Onboarding evidence · ${step.title}`,
          JSON.stringify(docMeta),
          savedFile.relativePath,
          input.file.originalname || 'onboarding-evidence.pdf',
          input.actorUserId
        ]
      );
      evidenceEntry = {
        documentId: doc.insertId,
        sha256,
        originalName: input.file.originalname || 'onboarding-evidence.pdf',
        stepKey,
        reason,
        actorUserId: Number(input.actorUserId),
        actorName,
        at
      };
      record.evidence = [...record.evidence, evidenceEntry];
      record.history = [
        ...record.history,
        {
          type: ONBOARDING_ACTION_HISTORY_TYPES.attach_evidence,
          action: 'attach_evidence',
          actorUserId: Number(input.actorUserId),
          actorName,
          reason,
          at,
          evidence: evidenceEntry
        }
      ];
    } else if (action === 'mark_complete') {
      const event = {
        type: ONBOARDING_ACTION_HISTORY_TYPES.mark_complete,
        action: 'mark_complete',
        active: true,
        actorUserId: Number(input.actorUserId),
        actorName,
        reason,
        at
      };
      record.decision = event;
      record.history = [...record.history, event];
    } else if (action === 'override_waive') {
      const event = {
        type: revoke ? ONBOARDING_ACTION_HISTORY_TYPES.revoke_waiver : ONBOARDING_ACTION_HISTORY_TYPES.override_waive,
        action: 'override_waive',
        revoke,
        active: !revoke,
        actorUserId: Number(input.actorUserId),
        actorName,
        reason,
        at
      };
      record.decision = revoke ? null : event;
      record.history = [...record.history, event];
    }

    const completedAt = record.decision?.active === true ? new Date() : null;
    await db.execute(
      `INSERT INTO hire_portal_submissions(user_id, phase, step_key, encrypted_value, completed_at)
       VALUES (?, 'onboarding', ?, ?, ?)
       ON DUPLICATE KEY UPDATE encrypted_value = VALUES(encrypted_value), completed_at = VALUES(completed_at)`,
      [input.userId, submissionKey, JSON.stringify(encrypt(JSON.stringify(record))), completedAt]
    );

    const auditAction =
      action === 'attach_evidence'
        ? 'onboarding_step_evidence_attached'
        : action === 'mark_complete'
          ? 'onboarding_step_marked_complete'
          : revoke
            ? 'onboarding_step_waiver_revoked'
            : 'onboarding_step_waived';

    await db.execute(
      'INSERT INTO user_activity_log(action_type, user_id, agency_id, metadata) VALUES (?, ?, ?, ?)',
      [
        auditAction,
        input.actorUserId,
        input.agencyId,
        JSON.stringify({
          candidateUserId: Number(input.userId),
          stepKey,
          action,
          revoke,
          reason,
          at,
          ...(evidenceEntry ? { documentId: evidenceEntry.documentId, sha256: evidenceEntry.sha256 } : {}),
          signatureCreated: false,
          acknowledgmentCreated: false
        })
      ]
    );

    await db.commit();
    committed = true;

    return {
      ok: true,
      stepKey,
      action,
      revoke,
      decision: record.decision,
      evidence: evidenceEntry,
      evidenceFiles: record.evidence,
      history: record.history,
      signatureCreated: false,
      acknowledgmentCreated: false
    };
  } catch (error) {
    await db.rollback();
    throw error;
  } finally {
    db.release();
    if (savedFile && !committed) {
      try {
        await (d.deleteFile || StorageService.deleteAdminDoc.bind(StorageService))(savedFile.relativePath);
      } catch {
        console.error('Uncommitted onboarding evidence upload needs storage cleanup.');
      }
    }
  }
}

export function attachOnboardingStepEvidence(input, d = {}) {
  return runStepMutation(input, 'attach_evidence', d);
}

export function markOnboardingStepComplete(input, d = {}) {
  return runStepMutation(input, 'mark_complete', d);
}

export function overrideOnboardingStep(input, d = {}) {
  return runStepMutation(input, 'override_waive', d);
}

export async function readOnboardingStepEvidence(input, d = {}) {
  await authorizeHireEvidence(input, d);
  if (!Number.isSafeInteger(Number(input.documentId)) || Number(input.documentId) < 1) {
    throw fail(400, 'Choose a saved evidence file.');
  }
  const [[doc]] = await (d.db || pool).execute(
    "SELECT storage_path, note_text, original_name FROM user_admin_docs WHERE id = ? AND user_id = ? AND doc_type = 'onboarding_step_evidence'",
    [input.documentId, input.userId]
  );
  let details = {};
  try {
    details = JSON.parse(doc?.note_text || '{}');
  } catch { /* ignore */ }
  if (!doc || Number(details?.agencyId) !== Number(input.agencyId)) {
    throw fail(404, 'Onboarding step evidence not found in this company.');
  }
  await (d.db || pool).execute(
    "INSERT INTO user_activity_log(action_type, user_id, agency_id, metadata) VALUES ('onboarding_step_evidence_viewed', ?, ?, ?)",
    [input.actorUserId, input.agencyId, JSON.stringify({ candidateUserId: Number(input.userId), documentId: Number(input.documentId) })]
  );
  return {
    bytes: await (d.readFile || StorageService.readObject.bind(StorageService))(doc.storage_path),
    filename: doc.original_name || 'onboarding-evidence.pdf'
  };
}
