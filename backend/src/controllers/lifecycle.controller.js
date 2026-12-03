import User from '../models/User.model.js';
/**
 * lifecycle.controller.js
 *
 * Handles HR Lifecycle tab operations:
 *   GET    /users/:id/lifecycle            Full lifecycle payload
 *   PATCH  /users/:id/lifecycle/dates      Update milestone dates
 *   PATCH  /users/:id/lifecycle/separation Update separation info
 *   POST   /users/:id/lifecycle/checklist/:definitionId/toggle  Check/uncheck item
 *   POST   /users/:id/lifecycle/checklist/:definitionId/not-applicable  Mark not needed / restore
 *   POST   /users/:id/lifecycle/checklist/:definitionId/attachment  Upload retroactive doc
 *   GET    /users/:id/lifecycle/checklist/:definitionId/attachment  Download attachment
 *   DELETE /users/:id/lifecycle/checklist/:definitionId/attachment  Remove attachment
 *   POST   /users/:id/lifecycle/sync       Re-run auto-sync
 */
import multer from 'multer';
import path from 'path';
import { EDITABLE_MILESTONE_FIELD_KEYS, getLifecycleData, saveMilestoneDates } from '../services/lifecycle.service.js';
import { syncLifecycleItems } from '../services/lifecycleSync.service.js';
import UserLifecycleChecklistItem from '../models/UserLifecycleChecklistItem.model.js';
import UserSeparationInfo from '../models/UserSeparationInfo.model.js';
import LifecycleChecklistDefinition from '../models/LifecycleChecklistDefinition.model.js';
import { scopeLifecycleItem } from '../services/lifecycleScope.service.js';
import StorageService from '../services/storage.service.js';
import DocumentEncryptionService from '../services/documentEncryption.service.js';
import { compressPdfBuffer } from '../services/pdfCompression.service.js';
import {
  FEDERAL_BG_ITEM_KEY,
  getExpirationYearsForAgency,
  getExpirationYearsForUser,
  mirrorBackgroundCheckInfoFields,
  resolveAgencyIdForUser,
  setExpirationYearsForAgency,
  syncFederalBackgroundExpiration,
} from '../services/federalBackgroundCheck.service.js';

const LIFECYCLE_PDF_MAX_STORED_BYTES = 15 * 1024 * 1024;
const LIFECYCLE_PDF_MAX_UPLOAD_BYTES = 50 * 1024 * 1024;
/** Compress scans that are close to or over the stored-size cap. */
const LIFECYCLE_PDF_COMPRESS_THRESHOLD_BYTES = 12 * 1024 * 1024;

const attachmentUpload = multer({
  storage: multer.memoryStorage(),
  fileFilter: (_req, file, cb) => {
    if (file.mimetype === 'application/pdf') cb(null, true);
    else cb(new Error('Only PDF files are allowed'), false);
  },
  limits: { fileSize: LIFECYCLE_PDF_MAX_UPLOAD_BYTES },
});

async function prepareLifecyclePdfBuffer(inputBuffer, { userId, definitionId }) {
  const originalSize = inputBuffer?.length || 0;
  if (!Buffer.isBuffer(inputBuffer) || originalSize === 0) {
    return { buffer: inputBuffer, compressed: false, originalSize, finalSize: originalSize };
  }

  let fileBuffer = inputBuffer;
  let compressed = false;

  if (originalSize >= LIFECYCLE_PDF_COMPRESS_THRESHOLD_BYTES) {
    const result = await compressPdfBuffer(fileBuffer, {
      label: `lifecycle-${userId}-${definitionId}`,
      preset: '/ebook',
    });
    if (result.compressed) {
      fileBuffer = result.buffer;
      compressed = true;
    }
  }

  if (fileBuffer.length > LIFECYCLE_PDF_MAX_STORED_BYTES) {
    const err = new Error(
      `This PDF is still too large after compression (${Math.round(fileBuffer.length / (1024 * 1024))}MB). Please use a lower-resolution scan or split the document.`
    );
    err.status = 413;
    throw err;
  }

  return { buffer: fileBuffer, compressed, originalSize, finalSize: fileBuffer.length };
}

const ATTACHMENT_INTEGRATION_TYPES = new Set(['document_task', 'manual']);

function canAttachToDefinition(def) {
  if (!def) return false;
  if (def.category !== 'compliance_documents') return false;
  return ATTACHMENT_INTEGRATION_TYPES.has(String(def.integration_type || '').toLowerCase());
}

async function loadAttachmentContext(req) {
  const userId = parseInt(req.params.id, 10);
  const definitionId = parseInt(req.params.definitionId, 10);
  if (!userId || !definitionId) {
    return { error: { status: 400, message: 'Invalid user id or definition id' } };
  }

  const def = await LifecycleChecklistDefinition.findById(definitionId);
  if (!def) return { error: { status: 404, message: 'Checklist item not found' } };
  if (!canAttachToDefinition(def)) {
    return { error: { status: 400, message: 'This checklist item does not support document uploads' } };
  }

  await UserLifecycleChecklistItem.ensureRows(userId, [definitionId]);
  const row = await UserLifecycleChecklistItem.findByUserAndDefinition(userId, definitionId);
  return { userId, definitionId, def, row };
}

async function deleteStoredAttachment(row) {
  if (!row?.attachment_storage_path) return;
  try {
    await StorageService.deleteLifecycleChecklistAttachment(row.attachment_storage_path);
  } catch {
    // best-effort
  }
}

// ─────────────────────────────────────────────────────────────────────────────

export const getUserLifecycle = async (req, res, next) => {
  try {
    const userId = parseInt(req.params.id, 10);
    if (!userId) return res.status(400).json({ error: { message: 'Invalid user id' } });

    // Run auto-sync on every load (non-blocking to response but awaited for accuracy)
    try {
      await syncLifecycleItems(userId);
    } catch {
      // sync failures are non-fatal
    }

    const data = await getLifecycleData(userId);
    const agencyId = await resolveAgencyIdForUser(userId, req.user?.scopedAgencyId || req.user?.agencyId);
    const { hireFollowupLifecycle } = await import('../services/hireFollowup.service.js');
    const actorAgencies = await User.getAgencies(req.user.id);
    if (agencyId && (req.user.role === 'super_admin' || actorAgencies.some(agency => Number(agency.id) === Number(agencyId)))) {
      data.onboarding.followup = await hireFollowupLifecycle(userId, agencyId);
    }
    res.json(data);
  } catch (err) {
    if (err.status === 404) return res.status(404).json({ error: { message: err.message } });
    next(err);
  }
};

export const updateLifecycleDates = async (req, res, next) => {
  try {
    const userId = parseInt(req.params.id, 10);
    if (!userId) return res.status(400).json({ error: { message: 'Invalid user id' } });

    const allowed = new Set(EDITABLE_MILESTONE_FIELD_KEYS);

    const payload = {};
    for (const [k, v] of Object.entries(req.body || {})) {
      if (allowed.has(k)) {
        payload[k] = v || null;
      }
    }

    await saveMilestoneDates(userId, payload);
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
};

export const updateLifecycleCredentials = async (req, res, next) => {
  try {
    const userId = parseInt(req.params.id, 10);
    if (!userId) return res.status(400).json({ error: { message: 'Invalid user id' } });
    const { saveLifecycleCredentials } = await import('../services/onboardingCredentialPacket.service.js');
    const credentials = await saveLifecycleCredentials(userId, req.body || {});
    res.json({ ok: true, credentials });
  } catch (err) {
    next(err);
  }
};

export const updateSeparationInfo = async (req, res, next) => {
  try {
    const userId = parseInt(req.params.id, 10);
    if (!userId) return res.status(400).json({ error: { message: 'Invalid user id' } });

    const {
      lastDayWorked,
      separationType,
      resignationReceivedDate,
      rehireEligible,
      exitInterviewCompleted,
      offboardingNotes,
      terminationDate,
    } = req.body || {};

    const validSepTypes = [null, undefined, 'voluntary', 'involuntary', ''];
    if (separationType !== undefined && !validSepTypes.includes(separationType)) {
      return res.status(400).json({ error: { message: 'separationType must be voluntary or involuntary' } });
    }

    // Setting / clearing termination_date enables (or disables) Lifecycle offboarding.
    if (terminationDate !== undefined) {
      const pool = (await import('../config/database.js')).default;
      const User = (await import('../models/User.model.js')).default;
      const existing = await User.findById(userId);
      if (!existing) return res.status(404).json({ error: { message: 'User not found' } });

      const nextDate = terminationDate
        ? String(terminationDate).trim().slice(0, 10)
        : null;
      if (nextDate && !/^\d{4}-\d{2}-\d{2}$/.test(nextDate)) {
        return res.status(400).json({ error: { message: 'terminationDate must be YYYY-MM-DD' } });
      }

      const hadDate = !!existing.termination_date;
      await pool.execute(
        `UPDATE users SET termination_date = ? WHERE id = ?`,
        [nextDate, userId]
      );

      // First time a termination date is set → scope offboarding checklist items.
      if (nextDate && !hadDate) {
        try {
          const { scopeOffboardingChecklist } = await import('../services/lifecycleScope.service.js');
          await scopeOffboardingChecklist(userId);
        } catch (scopeErr) {
          console.warn('[updateSeparationInfo] offboarding scope failed:', scopeErr?.message);
        }
      }
    }

    const row = await UserSeparationInfo.upsert(
      userId,
      {
        lastDayWorked: lastDayWorked || null,
        separationType: separationType || null,
        resignationReceivedDate: resignationReceivedDate || null,
        rehireEligible: rehireEligible != null ? !!rehireEligible : null,
        exitInterviewCompleted: !!exitInterviewCompleted,
        offboardingNotes: offboardingNotes || null,
      },
      req.user?.id
    );
    res.json({ ok: true, separation: row });
  } catch (err) {
    next(err);
  }
};

export const toggleLifecycleChecklistItem = async (req, res, next) => {
  try {
    const userId = parseInt(req.params.id, 10);
    const definitionId = parseInt(req.params.definitionId, 10);
    if (!userId || !definitionId) {
      return res.status(400).json({ error: { message: 'Invalid user id or definition id' } });
    }

    const { completed, completedAt } = req.body || {};
    if (typeof completed !== 'boolean') {
      return res.status(400).json({ error: { message: 'completed (boolean) is required' } });
    }

    const def = await LifecycleChecklistDefinition.findById(definitionId);
    if (!def) return res.status(404).json({ error: { message: 'Checklist item not found' } });

    const item = await UserLifecycleChecklistItem.toggle(userId, definitionId, completed, req.user?.id, completedAt);
    await scopeLifecycleItem(userId, def.item_key, 'manual', definitionId);

    if (def.item_key === FEDERAL_BG_ITEM_KEY) {
      try {
        await mirrorBackgroundCheckInfoFields(userId, {
          completed,
          completedAt: completed ? (completedAt || item?.completed_at || new Date()) : null,
        });
        await syncFederalBackgroundExpiration(userId, {
          preferredAgencyId: req.body?.agencyId || req.query?.agencyId || null,
        });
      } catch {
        // non-fatal
      }
    }

    res.json({ ok: true, item });
  } catch (err) {
    next(err);
  }
};

/** PATCH /users/:id/lifecycle/checklist/:definitionId/schedule */
export const setLifecycleChecklistScheduledAt = async (req, res, next) => {
  try {
    const userId = parseInt(req.params.id, 10);
    const definitionId = parseInt(req.params.definitionId, 10);
    if (!userId || !definitionId) {
      return res.status(400).json({ error: { message: 'Invalid user id or definition id' } });
    }

    const def = await LifecycleChecklistDefinition.findById(definitionId);
    if (!def) return res.status(404).json({ error: { message: 'Checklist item not found' } });
    if (def.item_key !== FEDERAL_BG_ITEM_KEY) {
      return res.status(400).json({
        error: { message: 'scheduled_at is only supported for Federal Background/Fingerprint Check' },
      });
    }

    const scheduledAt = req.body?.scheduledAt ?? req.body?.scheduled_at ?? null;
    const item = await UserLifecycleChecklistItem.setScheduledAt(userId, definitionId, scheduledAt);
    res.json({ ok: true, item });
  } catch (err) {
    next(err);
  }
};

/** GET /users/:id/lifecycle/federal-background-expiration-years */
export const getFederalBackgroundExpirationYears = async (req, res, next) => {
  try {
    const userId = parseInt(req.params.id, 10);
    if (!userId) return res.status(400).json({ error: { message: 'Invalid user id' } });
    const preferredAgencyId = req.query?.agencyId || req.body?.agencyId || null;
    const agencyId = await resolveAgencyIdForUser(userId, preferredAgencyId);
    const years = agencyId
      ? await getExpirationYearsForAgency(agencyId)
      : await getExpirationYearsForUser(userId, preferredAgencyId);
    res.json({ agencyId, years });
  } catch (err) {
    next(err);
  }
};

/**
 * PATCH /users/:id/lifecycle/federal-background-expiration-years
 * Updates the tenant-wide setting (3 or 5 years) for the user's agency and
 * recalculates every federal background/fingerprint expiration in that tenant.
 */
export const updateFederalBackgroundExpirationYears = async (req, res, next) => {
  try {
    const userId = parseInt(req.params.id, 10);
    if (!userId) return res.status(400).json({ error: { message: 'Invalid user id' } });

    const years = parseInt(req.body?.years, 10);
    const preferredAgencyId = req.body?.agencyId || req.query?.agencyId || null;
    const agencyId = await resolveAgencyIdForUser(userId, preferredAgencyId);
    if (!agencyId) {
      return res.status(400).json({ error: { message: 'Could not resolve agency for this user' } });
    }

    const result = await setExpirationYearsForAgency(agencyId, years);
    res.json({ ok: true, ...result });
  } catch (err) {
    if (err.status) return res.status(err.status).json({ error: { message: err.message } });
    next(err);
  }
};

export const setLifecycleChecklistNotApplicable = async (req, res, next) => {
  try {
    const userId = parseInt(req.params.id, 10);
    const definitionId = parseInt(req.params.definitionId, 10);
    if (!userId || !definitionId) {
      return res.status(400).json({ error: { message: 'Invalid user id or definition id' } });
    }

    const { notApplicable } = req.body || {};
    if (typeof notApplicable !== 'boolean') {
      return res.status(400).json({ error: { message: 'notApplicable (boolean) is required' } });
    }

    const def = await LifecycleChecklistDefinition.findById(definitionId);
    if (!def) return res.status(404).json({ error: { message: 'Checklist item not found' } });

    const item = await UserLifecycleChecklistItem.setNotApplicable(
      userId,
      definitionId,
      notApplicable,
      req.user?.id
    );
    if (notApplicable) {
      await scopeLifecycleItem(userId, def.item_key, 'manual', definitionId);
    }
    res.json({ ok: true, item });
  } catch (err) {
    next(err);
  }
};

export const syncLifecycle = async (req, res, next) => {
  try {
    const userId = parseInt(req.params.id, 10);
    if (!userId) return res.status(400).json({ error: { message: 'Invalid user id' } });

    await syncLifecycleItems(userId);
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
};

export const uploadLifecycleChecklistAttachment = [
  (req, res, next) => {
    attachmentUpload.single('file')(req, res, (err) => {
      if (err?.code === 'LIMIT_FILE_SIZE') {
        return res.status(413).json({
          error: {
            message: `PDF file is too large. Maximum upload size is ${Math.round(LIFECYCLE_PDF_MAX_UPLOAD_BYTES / (1024 * 1024))}MB.`,
          },
        });
      }
      if (err) return next(err);
      return next();
    });
  },
  async (req, res, next) => {
    try {
      const ctx = await loadAttachmentContext(req);
      if (ctx.error) return res.status(ctx.error.status).json({ error: { message: ctx.error.message } });

      if (!req.file) {
        return res.status(400).json({ error: { message: 'PDF file is required' } });
      }

      const { userId, definitionId, def, row } = ctx;
      const originalName = req.file.originalname || 'document.pdf';
      const safeExt = path.extname(originalName) || '.pdf';
      const filename = `${def.item_key || 'checklist'}-${Date.now()}${safeExt}`;

      const encryptionAad = JSON.stringify({
        userId,
        definitionId,
        itemKey: def.item_key,
        uploadType: 'lifecycle_checklist_attachment',
      });

      const prepared = await prepareLifecyclePdfBuffer(req.file.buffer, { userId, definitionId });
      let fileBuffer = prepared.buffer;
      let isEncrypted = false;
      let encryptionMeta = {
        encryptionKeyId: null,
        encryptionWrappedKeyB64: null,
        encryptionIvB64: null,
        encryptionAuthTagB64: null,
        encryptionAlg: null,
        encryptionAad: null,
      };

      if (DocumentEncryptionService.isConfigured()) {
        const enc = await DocumentEncryptionService.encryptBuffer(fileBuffer, { aad: encryptionAad });
        fileBuffer = enc.encryptedBuffer;
        isEncrypted = true;
        encryptionMeta = {
          encryptionKeyId: enc.encryptionKeyId,
          encryptionWrappedKeyB64: enc.encryptionWrappedKeyB64,
          encryptionIvB64: enc.encryptionIvB64,
          encryptionAuthTagB64: enc.encryptionAuthTagB64,
          encryptionAlg: enc.encryptionAlg,
          encryptionAad: encryptionAad,
        };
      }

      const storageResult = await StorageService.saveLifecycleChecklistAttachment({
        userId,
        definitionId,
        fileBuffer,
        filename,
        contentType: req.file.mimetype,
        isEncrypted,
      });

      if (row?.attachment_storage_path) {
        await deleteStoredAttachment(row);
      }

      const uploadedAt = new Date();
      const updated = await UserLifecycleChecklistItem.setAttachment(
        userId,
        definitionId,
        {
          storagePath: storageResult.relativePath,
          originalName,
          mimeType: req.file.mimetype || 'application/pdf',
          uploadedAt,
          uploadedByUserId: req.user?.id || null,
          isEncrypted,
          ...encryptionMeta,
        },
        { markComplete: true, completedByUserId: req.user?.id || null }
      );

      await scopeLifecycleItem(userId, def.item_key, 'manual', definitionId);

      res.status(201).json({
        ok: true,
        attachment: {
          hasAttachment: true,
          originalName,
          uploadedAt,
          isEncrypted,
        },
        item: updated,
      });
    } catch (err) {
      next(err);
    }
  },
];

export const downloadLifecycleChecklistAttachment = async (req, res, next) => {
  try {
    const ctx = await loadAttachmentContext(req);
    if (ctx.error) return res.status(ctx.error.status).json({ error: { message: ctx.error.message } });

    const { row } = ctx;
    if (!row?.attachment_storage_path) {
      return res.status(404).json({ error: { message: 'No attachment found for this item' } });
    }

    const encryptedBuffer = await StorageService.readObjectBuffer(row.attachment_storage_path);
    let outputBuffer = encryptedBuffer;

    if (row.attachment_is_encrypted) {
      outputBuffer = await DocumentEncryptionService.decryptBuffer({
        encryptedBuffer,
        encryptionKeyId: row.attachment_encryption_key_id,
        encryptionWrappedKeyB64: row.attachment_encryption_wrapped_key_b64,
        encryptionIvB64: row.attachment_encryption_iv_b64,
        encryptionAuthTagB64: row.attachment_encryption_auth_tag_b64,
        aad: row.attachment_encryption_aad,
      });
    }

    const downloadName = row.attachment_original_name || 'document.pdf';
    res.setHeader('Content-Type', row.attachment_mime_type || 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${downloadName.replace(/"/g, '')}"`);
    res.send(outputBuffer);
  } catch (err) {
    next(err);
  }
};

export const deleteLifecycleChecklistAttachment = async (req, res, next) => {
  try {
    const ctx = await loadAttachmentContext(req);
    if (ctx.error) return res.status(ctx.error.status).json({ error: { message: ctx.error.message } });

    const { userId, definitionId, row } = ctx;
    if (!row?.attachment_storage_path) {
      return res.status(404).json({ error: { message: 'No attachment found for this item' } });
    }

    await deleteStoredAttachment(row);
    await UserLifecycleChecklistItem.clearAttachment(userId, definitionId);

    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
};

/** GET /api/lifecycle/checklist-definitions — for document editor + package config dropdowns */
export const listChecklistDefinitions = async (req, res, next) => {
  try {
    const phase = String(req.query.phase || 'onboarding').toLowerCase();
    const defs = phase === 'offboarding'
      ? await LifecycleChecklistDefinition.findByPhase('offboarding')
      : await LifecycleChecklistDefinition.findByPhase('onboarding');

    const grouped = {};
    for (const def of defs) {
      const cat = def.category || 'other';
      if (!grouped[cat]) {
        grouped[cat] = {
          category: cat,
          label: LifecycleChecklistDefinition.categoryLabel(cat),
          items: []
        };
      }
      grouped[cat].items.push({
        id: def.id,
        itemKey: def.item_key,
        label: def.item_label,
        integrationType: def.integration_type,
        integrationRef: def.integration_ref,
        appliesTo: def.applies_to,
        isRequired: !!def.is_required
      });
    }

    const order = LifecycleChecklistDefinition.categoryOrder(phase);
    const groups = order.filter((c) => grouped[c]).map((c) => grouped[c]);

    res.json({ phase, groups, definitions: defs });
  } catch (err) {
    next(err);
  }
};
