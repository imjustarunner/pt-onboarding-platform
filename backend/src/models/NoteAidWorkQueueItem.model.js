import pool from '../config/database.js';
import { visibleClinicalWork, assertClinicalWorkActive } from '../services/clinicalWorkArchiveRead.service.js';
import { decryptChatText, encryptChatText, isChatEncryptionConfigured } from '../services/chatEncryption.service.js';

import { utcMysqlToIso, utcDateToZonedYmd } from '../utils/zonedWallTime.util.js';
import { SESSION_DOCUMENTATION_LEAD_MS } from '../utils/sessionDocumentationTiming.js';

const STATUSES = new Set(['not_started', 'started', 'completed', 'signed']);
const TERMINAL_TTL_HOURS = 24;

function safeInt(v) {
  const n = Number(v);
  return Number.isInteger(n) && n > 0 ? n : null;
}

function clampText(v, maxLen) {
  const s = v === null || v === undefined ? '' : String(v);
  const trimmed = s.trim();
  if (!maxLen) return trimmed;
  return trimmed.length > maxLen ? trimmed.slice(0, maxLen) : trimmed;
}

/** Serialize DATE / Date / ISO strings as YYYY-MM-DD (never weekday labels). */
function toDateOnly(value) {
  if (value == null || value === '') return null;
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    const y = value.getFullYear();
    const m = String(value.getMonth() + 1).padStart(2, '0');
    const d = String(value.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }
  const s = String(value).trim();
  const iso = s.match(/^(\d{4}-\d{2}-\d{2})/);
  if (iso) return iso[1];
  const withYear = s.match(
    /^(?:Sun|Mon|Tue|Wed|Thu|Fri|Sat)\s+[A-Za-z]{3}\s+\d{1,2}\s+\d{4}/i
  );
  if (withYear) {
    const parsed = new Date(withYear[0]);
    if (!Number.isNaN(parsed.getTime())) return toDateOnly(parsed);
  }
  return null;
}

function normalizeStatus(raw) {
  const s = String(raw || '').trim().toLowerCase();
  if (s === 'pending' || s === 'queued') return 'not_started';
  if (s === 'active' || s === 'in_progress') return 'started';
  if (s === 'done' || s === 'complete') return 'completed';
  if (s === 'completed_signed') return 'signed';
  return STATUSES.has(s) ? s : 'not_started';
}

function encryptPayload(obj) {
  const plain = JSON.stringify(obj && typeof obj === 'object' ? obj : {});
  if (!isChatEncryptionConfigured()) return plain;
  const { ciphertextB64, ivB64, authTagB64, keyId } = encryptChatText(plain);
  return JSON.stringify({
    _enc: true,
    keyId,
    iv: ivB64,
    tag: authTagB64,
    ciphertext: ciphertextB64
  });
}

function decryptPayload(raw) {
  if (raw === null || raw === undefined) return {};
  const text = String(raw);
  if (!text) return {};
  try {
    const parsed = JSON.parse(text);
    if (parsed?._enc && parsed.iv && parsed.tag) {
      if (!parsed.ciphertext) return {};
      const plain = decryptChatText({
        ciphertextB64: parsed.ciphertext,
        ivB64: parsed.iv,
        authTagB64: parsed.tag,
        keyId: parsed.keyId || null
      });
      try {
        const obj = JSON.parse(plain || '{}');
        return obj && typeof obj === 'object' ? obj : {};
      } catch {
        return {};
      }
    }
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function toApiItem(row) {
  if (!row) return null;
  const payload = decryptPayload(row.payload_enc);
  const missingDraft = Object.hasOwn(row, 'linked_draft_id') && row.draft_id && !row.linked_draft_id
    && !row.clinical_note_id && normalizeStatus(row.status) !== 'signed';
  const status = missingDraft ? 'not_started' : normalizeStatus(row.status);
  return {
    id: row.client_key || `srv_${row.id}`,
    serverId: Number(row.id),
    clientKey: row.client_key,
    agencyId: row.agency_id != null ? Number(row.agency_id) : null,
    clientId: row.client_id != null ? Number(row.client_id) : null,
    organizationId: row.organization_id != null ? Number(row.organization_id) : null,
    officeEventId: row.office_event_id != null ? Number(row.office_event_id) : null,
    clinicalSessionId: row.clinical_session_id != null ? Number(row.clinical_session_id) : null,
    taskId: row.task_id != null ? Number(row.task_id) : null,
    draftId: !missingDraft && row.draft_id != null ? Number(row.draft_id) : null,
    sourceIntakeNoteId: safeInt(payload.sourceIntakeNoteId),
    treatmentPlanId: safeInt(payload.treatmentPlanId),
    treatmentPlanPrepared: payload.treatmentPlanPrepared === true,
    clinicalNoteId: row.clinical_note_id != null ? Number(row.clinical_note_id) : null,
    date: row.service_day ?? toDateOnly(row.date_of_service),
    serviceCode: row.service_code || null,
    noteKind: row.note_kind || null,
    timeLabel: row.time_label || null,
    status,
    docStatus: status,
    clientName: payload.clientName || '',
    action: payload.action || '',
    importedFromEhr: payload.importedFromEhr === true,
    participantsSummary: payload.participantsSummary || null,
    locationLabel: payload.locationLabel || null,
    clientDob: payload.clientDob || null,
    durationMinutes: payload.durationMinutes != null ? Number(payload.durationMinutes) : null,
    scheduledStart: payload.scheduledStart || null,
    scheduledEnd: payload.scheduledEnd || null,
    appointmentId: safeInt(payload.appointmentId),
    sourceTimezone: payload.sourceTimezone || null,
    addonServiceCodes: Array.isArray(payload.addonServiceCodes) ? payload.addonServiceCodes : [],
    startedAt: missingDraft ? null : row.started_at || null,
    completedAt: missingDraft ? null : row.completed_at || null,
    signedAt: row.signed_at || null,
    updatedAt: row.updated_at || null,
    createdAt: row.created_at || null
  };
}

function buildPayloadFromItem(item = {}) {
  return {
    sourceIntakeNoteId: safeInt(item.sourceIntakeNoteId),
    treatmentPlanId: safeInt(item.treatmentPlanId),
    treatmentPlanPrepared: item.treatmentPlanPrepared === true,
    clientName: String(item.clientName || item.client_name || '').trim(),
    action: String(item.action || '').trim(),
    importedFromEhr: item.importedFromEhr === true,
    participantsSummary: item.participantsSummary || item.participants_summary || null,
    locationLabel: item.locationLabel || item.location_label || null,
    clientDob: item.clientDob || item.client_dob || null,
    durationMinutes: item.durationMinutes ?? item.duration_minutes ?? null,
    scheduledStart: item.scheduledStart || item.scheduled_start || null,
    scheduledEnd: item.scheduledEnd || item.scheduled_end || null,
    appointmentId: safeInt(item.appointmentId),
    sourceTimezone: item.sourceTimezone || null,
    addonServiceCodes: Array.isArray(item.addonServiceCodes) ? item.addonServiceCodes : []
  };
}

function resolveClientKey(item = {}) {
  const key = String(item.clientKey || item.client_key || item.id || '').trim();
  if (key && !/^srv_\d+$/.test(key)) return clampText(key, 96);
  if (item.taskId || item.task_id) return clampText(`task_${item.taskId || item.task_id}`, 96);
  return clampText(`wq_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`, 96);
}

function rowValuesFromItem(userId, item = {}) {
  const status = normalizeStatus(item.status || item.docStatus);
  const startedAt = item.startedAt || item.started_at || (status === 'started' || status === 'completed' || status === 'signed' ? new Date() : null);
  const completedAt = item.completedAt || item.completed_at || (status === 'completed' ? new Date() : null);
  const signedAt = item.signedAt || item.signed_at || (status === 'signed' ? new Date() : null);
  return {
    userId,
    agencyId: safeInt(item.agencyId ?? item.agency_id),
    clientId: safeInt(item.clientId ?? item.client_id),
    organizationId: safeInt(item.organizationId ?? item.organization_id),
    officeEventId: safeInt(item.officeEventId ?? item.office_event_id),
    clinicalSessionId: safeInt(item.clinicalSessionId ?? item.clinical_session_id),
    taskId: safeInt(item.taskId ?? item.task_id),
    draftId: status === 'signed' ? null : safeInt(item.draftId ?? item.draft_id),
    clinicalNoteId: safeInt(item.clinicalNoteId ?? item.clinical_note_id),
    clientKey: resolveClientKey(item),
    dateOfService: toDateOnly(item.date || item.dateOfService || item.date_of_service),
    serviceCode: item.serviceCode || item.service_code
      ? clampText(item.serviceCode || item.service_code, 32).toUpperCase()
      : null,
    noteKind: item.noteKind || item.note_kind
      ? clampText(item.noteKind || item.note_kind, 48)
      : null,
    timeLabel: item.timeLabel || item.time_label
      ? clampText(item.timeLabel || item.time_label, 32)
      : null,
    status,
    payloadEnc: encryptPayload(buildPayloadFromItem(item)),
    startedAt: startedAt ? new Date(startedAt) : null,
    completedAt: completedAt ? new Date(completedAt) : null,
    signedAt: signedAt ? new Date(signedAt) : null
  };
}

const documentableAppointmentStatuses = new Set(['scheduled', 'confirmed', 'client_confirmed', 'reschedule_requested', 'checked_in', 'completed']);

export function projectWorkQueueSchedule(row, item, now = Date.now()) {
  const officeOnly = !row.live_appointment_id && String(row.client_key || '').startsWith('booked_session_');
  const currentStart = row.live_start_at || (officeOnly ? row.live_office_start_at : null);
  if (!currentStart) return item;
  const liveStatus = String(row.live_status || '').toLowerCase();
  if (row.live_appointment_id && !documentableAppointmentStatuses.has(liveStatus)) return null;
  if (officeOnly && ['cancelled', 'canceled', 'voided', 'released'].includes(String(row.live_office_status || '').toLowerCase())) return null;
  const scheduledStart = utcMysqlToIso(currentStart);
  const startMs = Date.parse(scheduledStart);
  if (!Number.isFinite(startMs) || startMs > now + SESSION_DOCUMENTATION_LEAD_MS) return null;
  const sourceTimezone = row.live_source_timezone || item.sourceTimezone || 'UTC';
  const end = row.live_end_at || (officeOnly ? row.live_office_end_at : null);
  const scheduledEnd = utcMysqlToIso(end);
  const scheduledCode = String(row.live_service_code || (officeOnly ? row.live_office_service_code : '') || '').trim().toUpperCase();
  const unfinished = ['not_started', 'started'].includes(item.docStatus || item.status);
  return {
    ...item,
    serviceCode: unfinished && scheduledCode ? scheduledCode : item.serviceCode,
    appointmentId: Number(row.live_appointment_id) || item.appointmentId,
    date: utcDateToZonedYmd(scheduledStart, sourceTimezone),
    timeLabel: new Date(startMs).toLocaleTimeString('en-US', { timeZone: sourceTimezone, hour: 'numeric', minute: '2-digit' }),
    sourceTimezone,
    scheduledStart,
    scheduledEnd,
    durationMinutes: scheduledEnd ? Math.round((Date.parse(scheduledEnd) - startMs) / 60000) : item.durationMinutes
  };
}

class NoteAidWorkQueueItem {
  static async purgeExpiredTerminal({ hours = TERMINAL_TTL_HOURS } = {}) {
    const h = Math.max(1, Number(hours) || TERMINAL_TTL_HOURS);
    const [result] = await pool.execute(
      `DELETE FROM note_aid_work_queue_items
       WHERE ((status = 'signed' AND signed_at IS NOT NULL AND signed_at < (NOW() - INTERVAL ${h} HOUR))
          OR (status = 'completed' AND completed_at IS NOT NULL AND completed_at < (NOW() - INTERVAL ${h} HOUR)))
         AND LEFT(client_key,12) <> 'intake_plan_'
         AND NOT EXISTS (SELECT 1 FROM clinical_work_archive_resources r JOIN clinical_work_archives a ON a.id=r.archive_id
           WHERE r.resource_type='work_queue' AND r.resource_id=note_aid_work_queue_items.id AND a.restored_at IS NULL)`
    );
    return Number(result?.affectedRows || 0);
  }

  static async listForUser(userId, { purgeExpired = false, agencyId = null, now = Date.now() } = {}) {
    const uid = safeInt(userId);
    if (!uid) return [];
    if (purgeExpired) {
      await this.purgeExpiredTerminal();
    }
    const [rows] = await pool.execute(
      `SELECT q.*,CAST(q.date_of_service AS CHAR) AS service_day,d.id AS linked_draft_id,
         ap.id AS live_appointment_id, ap.start_at AS live_start_at, ap.end_at AS live_end_at,
         ap.status AS live_status, ap.source_timezone AS live_source_timezone, ap.service_code AS live_service_code,
         oe.start_at AS live_office_start_at, oe.end_at AS live_office_end_at, oe.status AS live_office_status, oe.service_code AS live_office_service_code
       FROM note_aid_work_queue_items q LEFT JOIN clinical_note_drafts d ON d.id=q.draft_id AND d.user_id=q.user_id
       LEFT JOIN appointments ap ON ap.id=(
         SELECT a.id FROM appointments a WHERE a.clinical_session_id=q.clinical_session_id
           AND a.provider_user_id=q.user_id AND a.agency_id=q.agency_id ORDER BY a.id DESC LIMIT 1
       )
       LEFT JOIN office_events oe ON oe.id=q.office_event_id AND ap.id IS NULL
         AND oe.clinical_session_id=q.clinical_session_id AND COALESCE(oe.booked_provider_id,oe.assigned_provider_id)=q.user_id
       WHERE q.user_id = ? ${agencyId ? "AND q.agency_id = ?" : ""}
       ORDER BY
         CASE q.status
           WHEN 'not_started' THEN 0
           WHEN 'started' THEN 1
           WHEN 'completed' THEN 2
           WHEN 'signed' THEN 3
           ELSE 4
         END,
         q.date_of_service IS NULL, q.date_of_service ASC,
         q.id ASC`,
      agencyId ? [uid, agencyId] : [uid]
    );
    return visibleClinicalWork((rows || []).map(row => projectWorkQueueSchedule(row, toApiItem(row), now)).filter(Boolean).map(row => ({ ...row, archiveResourceType: 'work_queue', id: row.serverId, clientQueueId: row.id })), { db: pool })
      .then(items => items.map(({ archiveResourceType, clientQueueId, ...row }) => ({ ...row, id: clientQueueId })));
  }

  static async findByIdForUser({ id, userId, executor = pool }) {
    const rowId = safeInt(id);
    const uid = safeInt(userId);
    if (!rowId || !uid) return null;
    const [rows] = await executor.execute(
      `SELECT *,CAST(date_of_service AS CHAR) AS service_day FROM note_aid_work_queue_items WHERE id = ? AND user_id = ? LIMIT 1`,
      [rowId, uid]
    );
    return rows?.[0] ? toApiItem(rows[0]) : null;
  }

  static async findByClientKeyForUser({ clientKey, userId, executor = pool }) {
    const uid = safeInt(userId);
    const key = clampText(clientKey, 96);
    if (!uid || !key) return null;
    const [rows] = await executor.execute(
      `SELECT *,CAST(date_of_service AS CHAR) AS service_day FROM note_aid_work_queue_items WHERE user_id = ? AND client_key = ? LIMIT 1`,
      [uid, key]
    );
    return rows?.[0] ? toApiItem(rows[0]) : null;
  }

  static async insertRow(vals, { executor = pool } = {}) {
    await assertClinicalWorkActive({ clinical_session_id: vals.clinicalSessionId, office_event_id: vals.officeEventId, draft_id: vals.draftId, clinical_note_id: vals.clinicalNoteId });
    const [result] = await executor.execute(
      `INSERT INTO note_aid_work_queue_items
        (user_id, agency_id, client_id, organization_id, office_event_id, clinical_session_id,
         task_id, draft_id, clinical_note_id, client_key, date_of_service, service_code,
         note_kind, time_label, status, payload_enc, started_at, completed_at, signed_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        vals.userId,
        vals.agencyId,
        vals.clientId,
        vals.organizationId,
        vals.officeEventId,
        vals.clinicalSessionId,
        vals.taskId,
        vals.draftId,
        vals.clinicalNoteId,
        vals.clientKey,
        vals.dateOfService,
        vals.serviceCode,
        vals.noteKind,
        vals.timeLabel,
        vals.status,
        vals.payloadEnc,
        vals.startedAt,
        vals.completedAt,
        vals.signedAt
      ]
    );
    return this.findByIdForUser({ id: result.insertId, userId: vals.userId, executor });
  }

  static async updateRow(id, userId, vals) {
    await assertClinicalWorkActive({ id, archiveResourceType: 'work_queue', clinical_session_id: vals.clinicalSessionId, office_event_id: vals.officeEventId, draft_id: vals.draftId, clinical_note_id: vals.clinicalNoteId });
    await pool.execute(
      `UPDATE note_aid_work_queue_items
       SET agency_id = ?, client_id = ?, organization_id = ?, office_event_id = ?,
           clinical_session_id = ?, task_id = ?, draft_id = ?, clinical_note_id = ?,
           date_of_service = CASE WHEN LEFT(client_key,12) = 'intake_plan_' AND date_of_service IS NOT NULL THEN date_of_service ELSE ? END,
           service_code = ?, note_kind = ?, time_label = ?,
           status = ?, payload_enc = ?, started_at = ?, completed_at = ?, signed_at = ?
       WHERE id = ? AND user_id = ?`,
      [
        vals.agencyId,
        vals.clientId,
        vals.organizationId,
        vals.officeEventId,
        vals.clinicalSessionId,
        vals.taskId,
        vals.draftId,
        vals.clinicalNoteId,
        vals.dateOfService,
        vals.serviceCode,
        vals.noteKind,
        vals.timeLabel,
        vals.status,
        vals.payloadEnc,
        vals.startedAt,
        vals.completedAt,
        vals.signedAt,
        id,
        userId
      ]
    );
    return this.findByIdForUser({ id, userId });
  }

  /** Full-queue reconcile for the owning user.
   * Upserts by client_key (or server id), deletes rows not present in `items`.
   * Empty `items` does NOT wipe — use clearForUser for intentional clear (guards reload races).
   */
  static async syncForUser(userId, items = []) {
    const uid = safeInt(userId);
    if (!uid) throw new Error('Invalid userId');

    const list = Array.isArray(items) ? items : [];
    if (!list.length) {
      return this.listForUser(uid, { purgeExpired: false });
    }
    const [existingRows] = await pool.execute(
      `SELECT id, client_key, clinical_session_id, office_event_id, status FROM note_aid_work_queue_items WHERE user_id = ?`,
      [uid]
    );
    const byKey = new Map((existingRows || []).map((r) => [String(r.client_key), Number(r.id)]));
    const byId = new Map((existingRows || []).map((r) => [Number(r.id), String(r.client_key)]));
    const activeRows = await visibleClinicalWork(existingRows || [], { db: pool, kind: 'work_queue' });
    const activeIds = new Set(activeRows.map(row => Number(row.id)));
    const keepIds = new Set((existingRows || []).filter(row => !activeIds.has(Number(row.id))).map(row => Number(row.id)));
    const completedIntakePlans = new Set((existingRows || []).filter(row =>
      row.status === 'completed' && String(row.client_key).startsWith('intake_plan_')).map(row => Number(row.id)));
    const out = [];

    for (const item of list) {
      const vals = rowValuesFromItem(uid, item);
      let rowId = safeInt(item.serverId || item.server_id);
      if (!rowId && byKey.has(vals.clientKey)) rowId = byKey.get(vals.clientKey);
      // If frontend still uses numeric id as item.id after prior sync
      if (!rowId && safeInt(item.id) && byId.has(safeInt(item.id))) {
        rowId = safeInt(item.id);
        vals.clientKey = byId.get(rowId) || vals.clientKey;
      }
      if (rowId && (completedIntakePlans.has(rowId) || (byId.has(rowId) && !activeIds.has(rowId)))) continue;

      let saved;
      if (rowId) {
        saved = await this.updateRow(rowId, uid, vals);
        keepIds.add(rowId);
      } else {
        saved = await this.insertRow(vals);
        if (saved?.serverId) keepIds.add(saved.serverId);
      }
      if (saved) out.push(saved);
    }

    const toDelete = (existingRows || [])
      // A delayed browser snapshot cannot remove newly discovered scheduled
      // work. Explicit row removal / Clear remain the intentional delete paths.
      .filter((row) => !row.clinical_session_id && !row.office_event_id && !String(row.client_key).startsWith('intake_plan_'))
      .map((r) => Number(r.id))
      .filter((id) => id && !keepIds.has(id));
    if (toDelete.length) {
      const placeholders = toDelete.map(() => '?').join(',');
      await pool.execute(
        `DELETE FROM note_aid_work_queue_items WHERE user_id = ? AND id IN (${placeholders})`,
        [uid, ...toDelete]
      );
    }

    return this.listForUser(uid, { purgeExpired: false });
  }

  static async appendForUser(userId, items = []) {
    const uid = safeInt(userId);
    if (!uid) throw new Error('Invalid userId');
    const list = Array.isArray(items) ? items : [];
    const out = [];
    for (const item of list) {
      const vals = rowValuesFromItem(uid, item);
      const existing = await this.findByClientKeyForUser({ clientKey: vals.clientKey, userId: uid });
      if (existing?.serverId) {
        out.push(await this.updateRow(existing.serverId, uid, vals));
      } else {
        out.push(await this.insertRow(vals));
      }
    }
    return out;
  }

  // Reconciliation must never reset an existing clinician's draft or task status.
  static async createIfMissingForUser(userId, item, { executor = pool } = {}) {
    const vals = rowValuesFromItem(safeInt(userId), item);
    const find = () => this.findByClientKeyForUser({ clientKey: vals.clientKey, userId: vals.userId, executor });
    const existing = await find();
    if (existing) return null;
    try { return await this.insertRow(vals,{executor}); }
    catch (error) { if (error.code === 'ER_DUP_ENTRY') return null; throw error; }
  }

  static async patchForUser({ id, userId, patch = {} }) {
    const uid = safeInt(userId);
    const rowId = safeInt(id);
    if (!uid || !rowId) return null;
    const current = await this.findByIdForUser({ id: rowId, userId: uid });
    if (!current) return null;
    const merged = { ...current, ...patch, id: current.clientKey, serverId: rowId, clientKey: current.clientKey };
    const vals = rowValuesFromItem(uid, merged);
    vals.clientKey = current.clientKey;
    return this.updateRow(rowId, uid, vals);
  }

  static async deleteForUser({ id, userId }) {
    const uid = safeInt(userId);
    const rowId = safeInt(id);
    if (!uid || !rowId) return 0;
    const current = await this.findByIdForUser({ id: rowId, userId: uid });
    if (!current) return 0;
    if (current.sourceIntakeNoteId) throw Object.assign(new Error('Finish the treatment plan to clear this task.'), { status: 409 });
    await assertClinicalWorkActive({ ...current, id: rowId, archiveResourceType: 'work_queue' });
    const [result] = await pool.execute(
      `DELETE FROM note_aid_work_queue_items WHERE id = ? AND user_id = ?`,
      [rowId, uid]
    );
    return Number(result?.affectedRows || 0);
  }

  static async clearForUser(userId) {
    const uid = safeInt(userId);
    if (!uid) return 0;
    const [existing] = await pool.execute("SELECT id FROM note_aid_work_queue_items WHERE user_id=? AND LEFT(client_key,12) <> 'intake_plan_'", [uid]);
    const active = await visibleClinicalWork(existing || [], { db: pool, kind: 'work_queue' });
    if (!active.length) return 0;
    const [result] = await pool.execute(
      `DELETE FROM note_aid_work_queue_items WHERE user_id = ? AND id IN (${active.map(() => '?').join(',')})`,
      [uid, ...active.map(row => row.id)]
    );
    return Number(result?.affectedRows || 0);
  }
}

export default NoteAidWorkQueueItem;
export { TERMINAL_TTL_HOURS };
