import { validationResult } from 'express-validator';
import NoteAidWorkQueueItem from '../models/NoteAidWorkQueueItem.model.js';
import { linkImportedPlannedServices } from '../services/noteAidPlannedClaim.service.js';
import { reconcileBookedSessionWork } from '../services/bookedSessionWorkQueue.service.js';
import { reconcileIntakeTreatmentPlanWork } from '../services/intakeTreatmentPlanWork.service.js';
import { logAuditEvent } from '../services/auditEvent.service.js';
import { h0002TaskAccess } from '../services/h0002TaskAccess.service.js';

function safeInt(v) {
  const n = Number(v);
  return Number.isInteger(n) && n > 0 ? n : null;
}

export async function listNoteAidWorkQueue(req, res) {
  try {
    const userId = safeInt(req.user?.id);
    if (!userId) return res.status(401).json({ error: { message: 'Unauthorized' } });
    const agencyId = req.auricwellPreview?.agencyId || null;
    if (String(req.query?.readOnly) !== '1' && !req.qaAuditor) {
      const added = await reconcileBookedSessionWork(req.user,{agencyId});
      if (added.length) await logAuditEvent(req,{actionType:'booked_session_work_items_added',agencyId,metadata:{workItemIds:added.map(item=>item.serverId),clinicalSessionIds:added.map(item=>item.clinicalSessionId)}});
      try { await reconcileIntakeTreatmentPlanWork(req.user, agencyId); }
      catch { console.warn('[my-work] Initial treatment-plan tasks could not be reconciled.'); }
    }
    const items = await NoteAidWorkQueueItem.listForUser(userId, { agencyId });
    items.push(...await h0002TaskAccess.pending(req.user,{agencyId}));
    return res.json({ items });
  } catch (error) {
    console.error('listNoteAidWorkQueue:', error);
    return res.status(500).json({ error: { message: error.message || 'Failed to load work queue' } });
  }
}

/** Full reconcile — source of truth for Clear / paste / lifecycle persist. */
export async function syncNoteAidWorkQueue(req, res) {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ error: { message: 'Invalid work queue payload', details: errors.array() } });
    }
    const userId = safeInt(req.user?.id);
    if (!userId) return res.status(401).json({ error: { message: 'Unauthorized' } });
    const items = Array.isArray(req.body?.items) ? req.body.items : [];
    if (items.length > 500) {
      return res.status(400).json({ error: { message: 'Work queue too large (max 500 items)' } });
    }
    const saved = await NoteAidWorkQueueItem.syncForUser(userId, items);
    return res.json({ items: saved });
  } catch (error) {
    console.error('syncNoteAidWorkQueue:', error);
    return res.status(500).json({ error: { message: error.message || 'Failed to sync work queue' } });
  }
}

/** Append / upsert without deleting other rows (Tasks hub handoff, Todo import). */
export async function appendNoteAidWorkQueue(req, res) {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ error: { message: 'Invalid work queue payload', details: errors.array() } });
    }
    const userId = safeInt(req.user?.id);
    if (!userId) return res.status(401).json({ error: { message: 'Unauthorized' } });
    const items = Array.isArray(req.body?.items) ? req.body.items : [];
    if (!items.length) return res.json({ items: [] });
    if (items.length > 200) {
      return res.status(400).json({ error: { message: 'Too many items (max 200)' } });
    }
    const prepared = await linkImportedPlannedServices(items.filter(item => item.importedFromEhr === true), req.user);
    let cursor = 0;
    const linked = items.map(item => item.importedFromEhr === true ? prepared[cursor++] : item);
    const saved = await NoteAidWorkQueueItem.appendForUser(userId, linked);
    return res.json({ items: saved });
  } catch (error) {
    console.error('appendNoteAidWorkQueue:', error);
    return res.status(error.status || 500).json({ error: { message: error.status ? error.message : 'Failed to append work queue' } });
  }
}

export async function patchNoteAidWorkQueueItem(req, res) {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ error: { message: 'Invalid patch', details: errors.array() } });
    }
    const userId = safeInt(req.user?.id);
    const id = safeInt(req.params?.id);
    if (!userId) return res.status(401).json({ error: { message: 'Unauthorized' } });
    const item = await NoteAidWorkQueueItem.patchForUser({ id, userId, patch: req.body || {} });
    if (!item) return res.status(404).json({ error: { message: 'Work queue item not found' } });
    return res.json({ item });
  } catch (error) {
    console.error('patchNoteAidWorkQueueItem:', error);
    return res.status(500).json({ error: { message: error.message || 'Failed to update work queue item' } });
  }
}

export async function deleteNoteAidWorkQueueItem(req, res) {
  try {
    const userId = safeInt(req.user?.id);
    const id = safeInt(req.params?.id);
    if (!userId) return res.status(401).json({ error: { message: 'Unauthorized' } });
    const deleted = await NoteAidWorkQueueItem.deleteForUser({ id, userId });
    if (deleted) {
      try { await logAuditEvent(req, { actionType: 'note_aid_work_item_removed', metadata: { workItemId: id } }); }
      catch { console.warn('[my-work] Work item removed. Audit delivery needs review.'); }
    }
    return res.json({ deleted });
  } catch (error) {
    console.error('deleteNoteAidWorkQueueItem:', error);
    return res.status(error.status || 500).json({ error: { message: error.status ? error.message : 'Failed to delete work queue item' } });
  }
}

export async function clearNoteAidWorkQueue(req, res) {
  try {
    const userId = safeInt(req.user?.id);
    if (!userId) return res.status(401).json({ error: { message: 'Unauthorized' } });
    const deleted = await NoteAidWorkQueueItem.clearForUser(userId);
    return res.json({ deleted });
  } catch (error) {
    console.error('clearNoteAidWorkQueue:', error);
    return res.status(500).json({ error: { message: error.message || 'Failed to clear work queue' } });
  }
}
