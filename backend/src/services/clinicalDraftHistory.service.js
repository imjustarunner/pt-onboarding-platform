import { createHash, randomUUID } from 'node:crypto';
import pool from '../config/database.js';
import { maybeEncryptNotePayload, maybeDecryptNotePayload } from './clinicalNoteCrypto.service.js';
import { clinicalDraftRevision } from '../utils/clinicalDraftRevision.js';
import { assertClinicalWorkActive } from './clinicalWorkArchiveRead.service.js';
import { isQuickCopyDraft } from '../utils/therapyNotesQuickGenerator.js';
import { CS_MSE_DEFAULTS } from '../../../frontend/src/utils/csNoteBuild.js';

export const clinicalDraftHistoryEnabled = () => process.env.CLINICAL_DRAFT_HISTORY_ENABLED === 'true';
const fail = (status, message, code = 'CLINICAL_DRAFT_HISTORY_UNAVAILABLE') => Object.assign(new Error(message), { status, code });
const id = value => /^\d+$/.test(String(value || '')) && Number.isSafeInteger(Number(value)) && Number(value) > 0 ? Number(value) : null;
const equalId = (a, b) => Number(a || 0) === Number(b || 0);
const digest = value => createHash('sha256').update(value).digest('hex');
const EVENTS = new Set(['observed_baseline', 'created', 'saved', 'generated', 'restored_text', 'device_text_restored', 'appointment_linked', 'service_changed', 'client_reassigned', 'archived', 'reopened', 'deleted', 'maintenance']);
const scopeColumns = ['user_id', 'agency_id', 'client_id', 'clinical_session_id', 'office_event_id'];
const historyScopeColumns = ['owner_user_id', 'agency_id', 'client_id', 'clinical_session_id', 'office_event_id'];
const currentClientAccess = async (...args) => (await import('./narrivaAccess.service.js')).requireNarrivaClient(...args);
const currentAgencyAccess = async (...args) => (await import('./narrivaAccess.service.js')).requireNarrivaAgency(...args);
const entryMetadata = row => ({
  id: String(row.id), capturedAt: row.captured_at, eventType: row.event_type,
  captureRevision: row.capture_revision, parentHistoryId: row.parent_history_id == null ? null : String(row.parent_history_id),
  restoredFromHistoryId: row.restored_from_history_id == null ? null : String(row.restored_from_history_id),
  actorKind: row.actor_kind, actorUserId: row.actor_user_id == null ? null : Number(row.actor_user_id)
});
function historyUnavailable(error) {
  if (error?.status) return error;
  return fail(503, 'Saved-version storage is unavailable. Your changes have not been acknowledged; keep this editor open and retry.', 'CLINICAL_DRAFT_HISTORY_UNAVAILABLE');
}

// Normalize every inner encryption envelope before encrypting the whole snapshot.
// A rotated history envelope therefore has one key dependency, not hidden old keys.
function decodeContent(value, decrypt, depth = 0, parseDocument = depth === 0) {
  if (depth > 30) throw fail(413, 'This draft is too deeply nested to preserve safely.');
  if (typeof value === 'string') {
    let parsed;
    try { parsed = JSON.parse(value); } catch { return value; }
    if (parsed?._enc === true) return decodeContent(decrypt(value), decrypt, depth + 1, true);
    return parseDocument ? decodeContent(parsed, decrypt, depth + 1, false) : value;
  }
  if (Array.isArray(value)) return value.map(child => decodeContent(child, decrypt, depth + 1));
  if (value && typeof value === 'object') {
    if (value._enc === true) return decodeContent(decrypt(JSON.stringify(value)), decrypt, depth + 1, true);
    return Object.fromEntries(Object.entries(value).map(([key, child]) => [key, decodeContent(child, decrypt, depth + 1)]));
  }
  return value;
}

export function draftHistorySnapshot(row, { decrypt = maybeDecryptNotePayload } = {}) {
  const inputText = row.input_text == null ? '' : decrypt(String(row.input_text));
  const output = decodeContent(row.output_json == null ? null : String(row.output_json), decrypt);
  const draft = Object.fromEntries(['id', ...scopeColumns, 'service_code', 'program_id', 'date_of_service', 'initials', 'archived_at', 'created_at', 'updated_at']
    .map(key => [key, row[key] instanceof Date ? row[key].toISOString() : row[key] ?? null]));
  const snapshot = { schemaVersion: 1, draft, inputText, output };
  if (Buffer.byteLength(JSON.stringify(snapshot), 'utf8') > 6 * 1024 * 1024) throw fail(413, 'This draft exceeds the saved-version size limit. Keep the editor open and reduce the draft before saving.');
  return snapshot;
}

/** Caller owns a transaction and a current draft row lock. Never call after commit. */
export async function captureClinicalDraftHistory(db, row, provenance = {}, dependencies = {}) {
  if (!(dependencies.enabled || clinicalDraftHistoryEnabled)()) return row;
  if (!row || !id(row.id) || !id(row.user_id)) throw fail(503, 'The saved draft identity could not be preserved.');
  const eventType = provenance.eventType || 'saved';
  if (!EVENTS.has(eventType)) throw fail(500, 'The draft history event is invalid.');
  const actorKind = provenance.actorKind || 'user';
  const actorUserId = actorKind === 'user' ? id(provenance.actorUserId) : null;
  const automationPrincipal = actorKind === 'system' ? String(provenance.automationPrincipal || '').trim().slice(0, 120) : null;
  if (!['user', 'system'].includes(actorKind) || (actorKind === 'user' && !actorUserId) || (actorKind === 'system' && !automationPrincipal)) throw fail(500, 'A real actor is required to preserve this draft version.');
  const revision = clinicalDraftRevision(row);
  try {
    const [[existing]] = await db.execute('SELECT id FROM clinical_note_draft_history WHERE draft_id=? AND capture_revision=? AND event_type=? LIMIT 1', [row.id, revision, eventType]);
    if (existing) return Object.assign(row, { historyCheckpointId: String(existing.id), historyRevision: revision });
    const [[parent]] = await db.execute('SELECT id FROM clinical_note_draft_history WHERE draft_id=? ORDER BY id DESC LIMIT 1', [row.id]);
    const encrypt = dependencies.encrypt || maybeEncryptNotePayload;
    const ciphertext = encrypt(JSON.stringify(draftHistorySnapshot(row, dependencies)));
    if (JSON.parse(ciphertext)?._enc !== true) throw fail(503, 'Draft history encryption is unavailable.');
    const [insert] = await db.execute(`INSERT INTO clinical_note_draft_history
      (draft_id,owner_user_id,agency_id,client_id,clinical_session_id,office_event_id,capture_revision,parent_history_id,
       payload_schema_version,payload_encrypted,payload_ciphertext_sha256,event_type,operation_id,actor_kind,actor_user_id,automation_principal,restored_from_history_id,captured_at)
      VALUES (?,?,?,?,?,?,?,?,1,?,?,?,?,?,?,?,?,UTC_TIMESTAMP(6))`, [row.id, row.user_id, row.agency_id ?? null, row.client_id ?? null,
      row.clinical_session_id ?? null, row.office_event_id ?? null, revision, parent?.id ?? null, ciphertext, digest(ciphertext), eventType,
      String(provenance.operationId || randomUUID()).slice(0, 80), actorKind, actorUserId, automationPrincipal, provenance.restoredFromHistoryId || null]);
    return Object.assign(row, { historyCheckpointId: String(insert.insertId), historyRevision: revision });
  } catch (error) { throw historyUnavailable(error); }
}

export async function seedClinicalDraftHistory(db, row, provenance, dependencies = {}) {
  if (!(dependencies.enabled || clinicalDraftHistoryEnabled)()) return;
  try {
    const [[existing]] = await db.execute('SELECT id FROM clinical_note_draft_history WHERE draft_id=? LIMIT 1', [row.id]);
    if (!existing) await captureClinicalDraftHistory(db, row, { ...provenance, eventType: 'observed_baseline', restoredFromHistoryId: null }, dependencies);
  } catch (error) { throw historyUnavailable(error); }
}

/** Wrap a raw writer already in a transaction; no SQL or ownership changes occur here. */
export async function captureDraftMutation(db, before, mutate, provenance, dependencies = {}) {
  if (!(dependencies.enabled || clinicalDraftHistoryEnabled)()) return mutate();
  await seedClinicalDraftHistory(db, before, provenance, dependencies);
  const result = await mutate();
  const [[after]] = await db.execute('SELECT * FROM clinical_note_drafts WHERE id=? FOR UPDATE', [before.id]);
  if (!after) throw fail(503, 'The updated draft could not be preserved.');
  await captureClinicalDraftHistory(db, after, provenance, dependencies);
  return result;
}

export function createClinicalDraftHistoryReader({ database = pool, clientAccess = currentClientAccess, agencyAccess = currentAgencyAccess,
  active = assertClinicalWorkActive, decrypt = maybeDecryptNotePayload, enabled = clinicalDraftHistoryEnabled } = {}) {
  async function authorize(draftId, user) {
    if (!id(draftId) || !id(user?.id)) throw fail(400, 'Select your saved draft.', 'CLINICAL_DRAFT_HISTORY_SCOPE');
    const [[draft]] = await database.execute('SELECT * FROM clinical_note_drafts WHERE id=? AND user_id=? LIMIT 1', [id(draftId), id(user.id)]);
    if (!draft || draft.archived_at || isQuickCopyDraft(draft)) throw fail(404, 'Saved versions are unavailable for this draft.', 'CLINICAL_DRAFT_HISTORY_SCOPE');
    if (draft.client_id) await clientAccess(user, draft.agency_id, draft.client_id);
    else await agencyAccess(user, draft.agency_id);
    await active({ id: draft.id, clinical_session_id: draft.clinical_session_id, office_event_id: draft.office_event_id, archiveResourceType: 'draft' });
    return draft;
  }
  async function recheck(draft, user) {
    const current = await authorize(draft.id, user);
    if (scopeColumns.some(column => !equalId(current[column], draft[column])) || clinicalDraftRevision(current) !== clinicalDraftRevision(draft)) {
      throw fail(409, 'The current draft changed while its saved versions were loading. Reopen the history before choosing text.', 'CLINICAL_DRAFT_HISTORY_CHANGED');
    }
  }
  async function scopedEntry(draft, historyId) {
    if (!id(historyId)) throw fail(400, 'Select a saved version.', 'CLINICAL_DRAFT_HISTORY_SCOPE');
    const [[entry]] = await database.execute(`SELECT * FROM clinical_note_draft_history WHERE id=? AND draft_id=? AND ${historyScopeColumns.map(column => `${column} <=> ?`).join(' AND ')} LIMIT 1`,
      [id(historyId), draft.id, ...scopeColumns.map(column => draft[column] ?? null)]);
    if (!entry) throw fail(404, 'This saved version is outside the current draft context.', 'CLINICAL_DRAFT_HISTORY_SCOPE');
    return entry;
  }
  return {
    authorize,
    async list({ draftId, user, cursor = null, limit = 20 }) {
      const draft = await authorize(draftId, user);
      if (!enabled()) return { enabled: false, items: [], nextCursor: null, currentRevision: clinicalDraftRevision(draft) };
      if (cursor != null && !id(cursor)) throw fail(400, 'The saved-version page is invalid.', 'CLINICAL_DRAFT_HISTORY_SCOPE');
      const count = Math.floor(Math.min(50, Math.max(1, Number(limit) || 20)));
      try {
        const [rows] = await database.execute(`SELECT id,captured_at,event_type,capture_revision,parent_history_id,restored_from_history_id,actor_kind,actor_user_id
          FROM clinical_note_draft_history WHERE draft_id=? AND ${historyScopeColumns.map(column => `${column} <=> ?`).join(' AND ')}${cursor ? ' AND id < ?' : ''}
          ORDER BY id DESC LIMIT ${Math.floor(count) + 1}`, [draft.id, ...scopeColumns.map(column => draft[column] ?? null), ...(cursor ? [id(cursor)] : [])]);
        const items = rows.slice(0, count).map(entryMetadata);
        await recheck(draft, user);
        return { enabled: true, items, nextCursor: rows.length > count ? items.at(-1)?.id : null, currentRevision: clinicalDraftRevision(draft) };
      } catch (error) { throw historyUnavailable(error); }
    },
    async detail({ draftId, historyId, user }) {
      const draft = await authorize(draftId, user);
      if (!enabled()) throw fail(409, 'Saved versions are not enabled in this environment.', 'CLINICAL_DRAFT_HISTORY_DISABLED');
      try {
        const entry = await scopedEntry(draft, historyId);
        if (digest(entry.payload_encrypted) !== entry.payload_ciphertext_sha256) throw fail(503, 'This saved version could not be verified. Its original bytes have been retained.');
        if (JSON.parse(entry.payload_encrypted)?._enc !== true) throw fail(503, 'This saved version is missing its protected encryption envelope.');
        const snapshot = JSON.parse(decrypt(entry.payload_encrypted));
        if (snapshot.schemaVersion !== 1 || !equalId(snapshot.draft?.id, draft.id)
          || scopeColumns.some(column => !equalId(snapshot.draft?.[column], draft[column]))) throw fail(503, 'This saved version does not match its protected draft identity.');
        const source = snapshot.output && typeof snapshot.output === 'object' ? snapshot.output : {};
        const sections = Object.fromEntries(Object.entries({ ...source.sections, ...source.meta?.sectionOverrides }).filter(([, value]) => typeof value === 'string'));
        await recheck(draft, user);
        await database.execute('INSERT INTO clinical_note_draft_history_reads (history_id,draft_id,actor_user_id,agency_id,client_id,read_at) VALUES (?,?,?,?,?,UTC_TIMESTAMP(6))', [entry.id, draft.id, user.id, draft.agency_id ?? null, draft.client_id ?? null]);
        return { enabled: true, entry: entryMetadata(entry), text: { inputText: String(snapshot.inputText || ''), sections },
          context: { serviceCode: snapshot.draft.service_code, dateOfService: snapshot.draft.date_of_service }, currentRevision: clinicalDraftRevision(draft) };
      } catch (error) { throw historyUnavailable(error); }
    }
  };
}
export const clinicalDraftHistoryReader = createClinicalDraftHistoryReader();

/** A restore is a new authored edit, never a resurrection of a signature/review. */
const GUIDED_TEXT = new Set(['sessionFocus','interventionsCustom','interventionUseMore','clientResponse','clientResponseMore','medicalNecessityNarrative','riskLevel','riskDetails','planEdited']);
const GUIDED_LIST = new Set(['interventionsSelected','interventionUse','symptomsSelected','affectAreas']);
export function restoredGuidedAnswers(value) {
  const invalid = () => fail(422, 'Recover only the recorded Smart Notes answers; confirm current encounter details separately.', 'CLINICAL_DRAFT_HISTORY_TEXT');
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw invalid();
  const result = {};
  for (const [key, answer] of Object.entries(value)) {
    if (GUIDED_TEXT.has(key)) {
      if (typeof answer !== 'string' || answer.length > 100000) throw invalid();
      result[key] = answer;
    } else if (GUIDED_LIST.has(key)) {
      if (!Array.isArray(answer) || answer.length > 150 || answer.some(item => typeof item !== 'string' || item.length > 2000)) throw invalid();
      result[key] = [...answer];
    } else if (key === 'mse') {
      if (!answer || typeof answer !== 'object' || Array.isArray(answer) || Object.entries(answer).some(([field, text]) => !Object.hasOwn(CS_MSE_DEFAULTS, field) || typeof text !== 'string' || text.length > 2000)) throw invalid();
      result[key] = { ...answer };
    } else throw invalid();
  }
  return result;
}
export function restoredDraftOutput(currentOutput, incomingOutput, { allowGuided = false } = {}) {
  const sections = incomingOutput?.sections;
  if (!sections || typeof sections !== 'object' || Array.isArray(sections) || Object.keys(sections).length > 100
      || Object.entries(sections).some(([key, value]) => key.length > 160 || typeof value !== 'string')) throw fail(422, 'Choose narrative and section text to restore.', 'CLINICAL_DRAFT_HISTORY_TEXT');
  const meta = { ...(currentOutput?.meta || {}) };
  for (const key of Object.keys(meta)) if (/progressEvidence|generationReceipt|reviewToken|reviewId|reviewReceipt|quickSign|complianceReview|approvedReview|sectionOverrides|draftApproval|approvalToken|narrivaReview|narrivaPreflight/i.test(key)) delete meta[key];
  if (incomingOutput.smartNotes !== undefined) {
    if (!allowGuided) throw fail(422, 'Saved-version restoration supports narrative and section text.', 'CLINICAL_DRAFT_HISTORY_TEXT');
    meta.smartNotes = { ...meta.smartNotes, ...restoredGuidedAnswers(incomingOutput.smartNotes),
      startConfirmed:false, endConfirmed:false, participantsConfirmed:false, planAccepted:false };
  } else if (allowGuided && meta.smartNotes) {
    meta.smartNotes = { ...meta.smartNotes, startConfirmed:false, endConfirmed:false, participantsConfirmed:false, planAccepted:false };
  }
  return { ...currentOutput, sections: { ...sections }, meta };
}

/** Same session-then-note lock order as canonical attachment; caller releases after main CAS. */
export async function lockDraftTextRestore({ agencyId, clientId, clinicalSessionId, officeEventId = null, draftId = null, userId }, { clinicalDatabase = null, reopening = false } = {}) {
  if (!clientId) return null;
  const clinical = clinicalDatabase || (await import('../config/clinicalDatabase.js')).default;
  const connection = await clinical.getConnection();
  try {
    await connection.beginTransaction();
    if (clinicalSessionId) {
      const [[session]] = await connection.execute('SELECT id,office_event_id FROM clinical_sessions WHERE id=? AND agency_id=? AND client_id=? AND provider_user_id=? FOR UPDATE',
        [clinicalSessionId, agencyId, clientId, userId]);
      if (!session || (officeEventId && !equalId(session.office_event_id,officeEventId))) throw fail(409, 'The current encounter could not be verified for restoration.', 'CLINICAL_DRAFT_HISTORY_SCOPE');
    } else if (officeEventId) {
      const [sessions] = await connection.execute('SELECT id,office_event_id FROM clinical_sessions WHERE agency_id=? AND client_id=? AND provider_user_id=? AND office_event_id=? FOR UPDATE',
        [agencyId,clientId,userId,officeEventId]);
      if (sessions.length!==1) throw fail(409, 'The current office encounter needs review before recovering this text.', 'CLINICAL_DRAFT_HISTORY_SCOPE');
      clinicalSessionId=sessions[0].id;
    }
    const [[signed]] = await connection.execute(`SELECT id FROM clinical_notes WHERE agency_id=? AND client_id=? AND is_deleted=0
      AND (JSON_UNQUOTE(JSON_EXTRACT(metadata_json,'$.draftId'))=? OR clinical_session_id=?)
      ${reopening ? '' : "AND (provider_signed_at IS NOT NULL OR supervisor_cosigned_at IS NOT NULL OR content_review_source='provider_review' OR is_legal_hold=1)"}
      LIMIT 1 FOR UPDATE`,
      [agencyId, clientId, String(draftId || 0), clinicalSessionId || 0]);
    if (signed && reopening) throw fail(409, 'This appointment already has a chart note. Open it from My Schedule.', 'CLINICAL_DRAFT_NOT_EDITABLE');
    if (signed) throw fail(409, 'This encounter already has a signed, provider-reviewed, or protected clinical record. Use its amendment workflow.', 'CLINICAL_DRAFT_NOT_EDITABLE');
    return connection;
  } catch (error) {
    await connection.rollback();connection.release();throw error;
  }
}
