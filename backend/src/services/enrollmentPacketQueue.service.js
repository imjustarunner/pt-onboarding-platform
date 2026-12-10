/**
 * Enrollment packet processing queue, ownership locking, structured exceptions,
 * duplicate-client check, accountability history, and follow-up transitions.
 *
 * Gracefully degrades if Migration 1953 tables are absent in mocked unit tests,
 * while enforcing full transactional optimistic locking + audit trail in MySQL.
 */
import pool from '../config/database.js';
import { isPaperPacketClient } from '../utils/paperPacketClient.js';

export const QUEUE_STATUSES = Object.freeze([
  'ready_to_process',
  'in_progress',
  'needs_followup',
  'awaiting_insurance',
  'processed'
]);

export const EXCEPTION_CODES = Object.freeze([
  'missing_from_packet',
  'unreadable',
  'conflicting_information',
  'guardian_followup_required',
  'school_followup_required',
  'missing_signature',
  'clinical_review_required',
  'outdated_or_unmatched_packet_version',
  'not_applicable'
]);

const LOCK_TTL_MINUTES = 15;
const SUPERVISOR_ROLES = new Set(['super_admin', 'admin', 'supervisor']);

const fail = (message, status = 400, extra = {}) => Object.assign(new Error(message), { status, ...extra });

function parseJson(raw, fallback = null) {
  if (raw == null) return fallback;
  if (typeof raw === 'object') return raw;
  try {
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

export async function sessionsTableExists(db = pool) {
  try {
    const [rows] = await db.execute(
      `SELECT COUNT(*) AS cnt FROM information_schema.tables
       WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'enrollment_packet_processing_sessions'`
    );
    return Number(rows?.[0]?.cnt || 0) > 0;
  } catch {
    return false;
  }
}

export function deriveQueueStatusFromClientRow(row, session = null) {
  const docs = parseJson(row?.onboarding_docs_json, {});
  const pp = docs?.paperProcessing || {};
  const isProcessed = Boolean(pp.processedAt || session?.completed_at || session?.queue_status === 'processed' || session?.queue_status === 'awaiting_insurance');
  if (isProcessed) {
    if (
      session?.queue_status === 'awaiting_insurance' ||
      pp.insuranceHandoff?.status === 'created' ||
      pp.insuranceHandoff?.status === 'updated' ||
      pp.insuranceReview?.followUpRequired
    ) {
      return 'awaiting_insurance';
    }
    return 'processed';
  }
  if (session?.queue_status && QUEUE_STATUSES.includes(session.queue_status)) {
    return session.queue_status;
  }
  if (pp.followUpStatus === 'needs_followup' || (Array.isArray(pp.exceptions) && pp.exceptions.some((e) => !e.resolvedAt))) {
    return 'needs_followup';
  }
  if ((Array.isArray(pp.completedSteps) && pp.completedSteps.length > 0) || pp.workingDraftEnc || pp.startedAt) {
    return 'in_progress';
  }
  return 'ready_to_process';
}

export function normalizeExceptionsList(input = []) {
  if (!Array.isArray(input)) return [];
  return input
    .map((item, idx) => {
      const code = String(item?.code || '').trim().toLowerCase();
      if (!EXCEPTION_CODES.includes(code)) return null;
      const reason = String(item?.reason || item?.note || '').trim().slice(0, 500);
      const nextAction = String(item?.nextAction || '').trim().slice(0, 500);
      if (!reason && code !== 'not_applicable') return null;
      const pageNum = Number(item?.sourcePage ?? item?.page);
      return {
        id: String(item?.id || `exc-${Date.now()}-${idx}`),
        code,
        fieldKey: item?.fieldKey ? String(item.fieldKey).trim().slice(0, 80) : null,
        stepKey: item?.stepKey ? String(item.stepKey).trim().slice(0, 40) : null,
        reason: reason || 'Not applicable',
        ownerRole: String(item?.ownerRole || (code === 'clinical_review_required' ? 'clinical' : code === 'school_followup_required' ? 'school' : 'support')).trim().slice(0, 40),
        ownerUserId: Number(item?.ownerUserId) || null,
        sourcePage: Number.isInteger(pageNum) && pageNum > 0 && pageNum <= 100 ? pageNum : null,
        nextAction: nextAction || null,
        createdAt: item?.createdAt || new Date().toISOString(),
        createdByUserId: Number(item?.createdByUserId) || null,
        resolvedAt: item?.resolvedAt || null,
        resolvedByUserId: Number(item?.resolvedByUserId) || null
      };
    })
    .filter(Boolean);
}

export async function ensureProcessingSession(
  {
    clientId,
    agencyId,
    schoolOrganizationId = null,
    phiDocumentId,
    referralDraftId = null,
    receiptDate = null,
    template = null,
    actorUserId = null
  },
  db = pool
) {
  const cid = Number(clientId || 0);
  const aid = Number(agencyId || 0);
  const docId = Number(phiDocumentId || 0);
  if (!cid || !aid || !docId) return null;
  if (!(await sessionsTableExists(db))) return null;

  await db.execute(
    `INSERT INTO enrollment_packet_processing_sessions
       (client_id, agency_id, school_organization_id, phi_document_id, referral_draft_id,
        queue_status, template_id, template_version, packet_locale, packet_receipt_date,
        started_by_user_id, started_at, last_activity_at, last_activity_by_user_id)
     VALUES (?, ?, ?, ?, ?, 'ready_to_process', ?, ?, ?, ?, ?, NULL, NOW(), ?)
     ON DUPLICATE KEY UPDATE
       template_id = COALESCE(VALUES(template_id), template_id),
       template_version = COALESCE(VALUES(template_version), template_version),
       packet_locale = COALESCE(VALUES(packet_locale), packet_locale),
       packet_receipt_date = COALESCE(VALUES(packet_receipt_date), packet_receipt_date),
       referral_draft_id = COALESCE(VALUES(referral_draft_id), referral_draft_id)`,
    [
      cid,
      aid,
      Number(schoolOrganizationId) || null,
      docId,
      Number(referralDraftId) || null,
      template?.templateId || null,
      template?.versionLabel || null,
      template?.locale || null,
      receiptDate ? String(receiptDate).slice(0, 10) : null,
      Number(actorUserId) || null,
      Number(actorUserId) || null
    ]
  );

  const [[row]] = await db.execute(
    `SELECT * FROM enrollment_packet_processing_sessions WHERE client_id = ? AND phi_document_id = ? LIMIT 1`,
    [cid, docId]
  );
  return row || null;
}

export async function appendProcessingEvent(
  { sessionId, clientId, agencyId, phiDocumentId, actorUserId = null, eventType, stepKey = null, details = {} },
  db = pool
) {
  if (!sessionId || !clientId || !agencyId || !phiDocumentId || !eventType) return;
  try {
    await db.execute(
      `INSERT INTO enrollment_packet_processing_events
         (session_id, client_id, agency_id, phi_document_id, actor_user_id, event_type, step_key, details_json)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        sessionId,
        Number(clientId),
        Number(agencyId),
        Number(phiDocumentId),
        Number(actorUserId) || null,
        String(eventType).slice(0, 64),
        stepKey ? String(stepKey).slice(0, 40) : null,
        JSON.stringify(details || {})
      ]
    );
  } catch {
    // Non-fatal in partial schemas
  }
}

/**
 * Claim/refresh active processing ownership lease with optimistic record_version check.
 * Prevents two employees from processing the same packet simultaneously.
 */
export async function claimPacketForProcessing(
  { clientId, agencyId, schoolOrganizationId = null, documentId, actorUserId, actorRole = 'support', expectedRecordVersion = null, forceTakeover = false },
  db = pool
) {
  const cid = Number(clientId || 0);
  const aid = Number(agencyId || 0);
  const docId = Number(documentId || 0);
  const uid = Number(actorUserId || 0);
  if (!cid || !aid || !docId || !uid) throw fail('Invalid packet claim parameters.');
  if (!(await sessionsTableExists(db))) {
    return { claimed: true, recordVersion: 1, lockedByUserId: uid, ephemeral: true };
  }

  const session = await ensureProcessingSession({ clientId: cid, agencyId: aid, schoolOrganizationId, phiDocumentId: docId, actorUserId: uid }, db);
  if (!session) return { claimed: true, recordVersion: 1, lockedByUserId: uid };

  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();
    const [[locked]] = await conn.execute(
      `SELECT s.*, CONCAT_WS(' ', u.first_name, u.last_name) AS locked_by_name
       FROM enrollment_packet_processing_sessions s
       LEFT JOIN users u ON u.id = s.locked_by_user_id
       WHERE s.id = ? AND s.agency_id = ?
       FOR UPDATE`,
      [session.id, aid]
    );
    if (!locked) throw fail('Processing session not found.', 404);

    if (expectedRecordVersion != null && Number(locked.record_version) !== Number(expectedRecordVersion)) {
      throw fail('This packet was updated by another session. Reload before continuing.', 409, {
        code: 'RECORD_VERSION_CONFLICT',
        currentRecordVersion: Number(locked.record_version)
      });
    }

    const nowMs = Date.now();
    const expiresMs = locked.lock_expires_at ? new Date(locked.lock_expires_at).getTime() : 0;
    const heldByOther = locked.locked_by_user_id && Number(locked.locked_by_user_id) !== uid && expiresMs > nowMs;

    if (heldByOther) {
      const canOverride = forceTakeover === true && SUPERVISOR_ROLES.has(String(actorRole || '').toLowerCase());
      if (!canOverride) {
        throw fail(
          `This packet is currently being processed by ${locked.locked_by_name || 'another staff member'}. Open the next packet or wait for them to finish.`,
          409,
          {
            code: 'PACKET_LOCKED',
            lockedByUserId: Number(locked.locked_by_user_id),
            lockedByName: locked.locked_by_name || null,
            lockExpiresAt: locked.lock_expires_at
          }
        );
      }
    }

    const nextVersion = Number(locked.record_version || 1) + 1;
    const nextStatus = locked.queue_status === 'ready_to_process' ? 'in_progress' : locked.queue_status;

    await conn.execute(
      `UPDATE enrollment_packet_processing_sessions
       SET locked_by_user_id = ?,
           locked_at = NOW(),
           lock_expires_at = DATE_ADD(NOW(), INTERVAL ? MINUTE),
           assigned_user_id = COALESCE(assigned_user_id, ?),
           started_by_user_id = COALESCE(started_by_user_id, ?),
           started_at = COALESCE(started_at, NOW()),
           queue_status = ?,
           record_version = ?,
           last_activity_at = NOW(),
           last_activity_by_user_id = ?
       WHERE id = ?`,
      [uid, LOCK_TTL_MINUTES, uid, uid, nextStatus, nextVersion, uid, locked.id]
    );

    await appendProcessingEvent(
      {
        sessionId: locked.id,
        clientId: cid,
        agencyId: aid,
        phiDocumentId: docId,
        actorUserId: uid,
        eventType: heldByOther ? 'supervisor_lock_takeover' : 'session_claimed',
        details: {
          previousOwnerUserId: heldByOther ? Number(locked.locked_by_user_id) : null,
          recordVersion: nextVersion
        }
      },
      conn
    );

    await conn.commit();
    return {
      claimed: true,
      sessionId: Number(locked.id),
      recordVersion: nextVersion,
      queueStatus: nextStatus,
      lockedByUserId: uid,
      lockExpiresAt: new Date(Date.now() + LOCK_TTL_MINUTES * 60 * 1000).toISOString()
    };
  } catch (error) {
    await conn.rollback().catch(() => {});
    throw error;
  } finally {
    conn.release();
  }
}

export async function releasePacketClaim({ clientId, agencyId, documentId, actorUserId }, db = pool) {
  if (!(await sessionsTableExists(db))) return { released: true };
  const [res] = await db.execute(
    `UPDATE enrollment_packet_processing_sessions
     SET locked_by_user_id = NULL, locked_at = NULL, lock_expires_at = NULL, last_activity_at = NOW()
     WHERE client_id = ? AND agency_id = ? AND phi_document_id = ? AND (locked_by_user_id = ? OR locked_by_user_id IS NULL)`,
    [Number(clientId), Number(agencyId), Number(documentId), Number(actorUserId)]
  );
  return { released: Number(res?.affectedRows || 0) > 0 };
}

export async function recordSessionProgress(
  {
    clientId,
    agencyId,
    schoolOrganizationId = null,
    documentId,
    actorUserId,
    stepKey = null,
    queueStatus = null,
    exceptions = undefined,
    provenanceSummary = undefined,
    clinicalReviewRequired = undefined,
    insuranceTaskId = undefined,
    insuranceHandoffStatus = undefined,
    completed = false,
    eventType = 'step_saved',
    eventDetails = {}
  },
  db = pool
) {
  if (!(await sessionsTableExists(db))) return null;
  const session = await ensureProcessingSession(
    { clientId, agencyId, schoolOrganizationId, phiDocumentId: documentId, actorUserId },
    db
  );
  if (!session) return null;

  const stepTimestamps = parseJson(session.step_timestamps_json, {});
  if (stepKey) {
    stepTimestamps[stepKey] = {
      savedAt: new Date().toISOString(),
      savedByUserId: Number(actorUserId) || null
    };
  }

  const nextStatus = queueStatus && QUEUE_STATUSES.includes(queueStatus)
    ? queueStatus
    : completed
      ? (insuranceHandoffStatus === 'created' || insuranceHandoffStatus === 'updated' ? 'awaiting_insurance' : 'processed')
      : session.queue_status === 'ready_to_process'
        ? 'in_progress'
        : session.queue_status;

  const nextExceptions = exceptions !== undefined ? normalizeExceptionsList(exceptions) : parseJson(session.exceptions_json, []);
  const nextProvenance = provenanceSummary !== undefined ? provenanceSummary : parseJson(session.provenance_summary_json, {});
  const nextClinical = clinicalReviewRequired !== undefined ? (clinicalReviewRequired ? 1 : 0) : Number(session.clinical_review_required || 0);

  await db.execute(
    `UPDATE enrollment_packet_processing_sessions
     SET queue_status = ?,
         assigned_user_id = COALESCE(assigned_user_id, ?),
         started_by_user_id = COALESCE(started_by_user_id, ?),
         started_at = COALESCE(started_at, NOW()),
         last_activity_at = NOW(),
         last_activity_by_user_id = ?,
         completed_by_user_id = CASE WHEN ? = 1 THEN COALESCE(completed_by_user_id, ?) ELSE completed_by_user_id END,
         completed_at = CASE WHEN ? = 1 THEN COALESCE(completed_at, NOW()) ELSE completed_at END,
         locked_by_user_id = CASE WHEN ? = 1 THEN NULL ELSE locked_by_user_id END,
         lock_expires_at = CASE WHEN ? = 1 THEN NULL ELSE lock_expires_at END,
         clinical_review_required = ?,
         clinical_review_routed_at = CASE WHEN ? = 1 THEN COALESCE(clinical_review_routed_at, NOW()) ELSE clinical_review_routed_at END,
         insurance_task_id = COALESCE(?, insurance_task_id),
         insurance_handoff_status = COALESCE(?, insurance_handoff_status),
         step_timestamps_json = ?,
         exceptions_json = ?,
         provenance_summary_json = ?,
         record_version = record_version + 1
     WHERE id = ?`,
    [
      nextStatus,
      Number(actorUserId) || null,
      Number(actorUserId) || null,
      Number(actorUserId) || null,
      completed ? 1 : 0,
      Number(actorUserId) || null,
      completed ? 1 : 0,
      completed ? 1 : 0,
      completed ? 1 : 0,
      nextClinical,
      nextClinical,
      insuranceTaskId !== undefined ? (Number(insuranceTaskId) || null) : null,
      insuranceHandoffStatus || null,
      JSON.stringify(stepTimestamps),
      JSON.stringify(nextExceptions),
      JSON.stringify(nextProvenance),
      session.id
    ]
  );

  await appendProcessingEvent(
    {
      sessionId: session.id,
      clientId,
      agencyId,
      phiDocumentId: documentId,
      actorUserId,
      eventType,
      stepKey,
      details: eventDetails
    },
    db
  );

  const [[updated]] = await db.execute(
    'SELECT * FROM enrollment_packet_processing_sessions WHERE id = ? LIMIT 1',
    [session.id]
  );
  return updated || null;
}

export async function recordSupervisorOverride(
  { clientId, agencyId, schoolOrganizationId = null, documentId, actorUserId, actorRole, overrideType, reason, details = {} },
  db = pool
) {
  if (!SUPERVISOR_ROLES.has(String(actorRole || '').toLowerCase())) {
    throw fail('Supervisor or admin permission is required for an override.', 403);
  }
  const cleanReason = String(reason || '').trim();
  if (cleanReason.length < 8) {
    throw fail('Provide a clear written reason (at least 8 characters) for this supervisor override.');
  }
  const record = {
    overrideType: String(overrideType || 'administrative_override').slice(0, 60),
    reason: cleanReason.slice(0, 500),
    actorUserId: Number(actorUserId),
    actorRole: String(actorRole),
    at: new Date().toISOString(),
    details
  };
  if (await sessionsTableExists(db)) {
    const session = await ensureProcessingSession(
      { clientId, agencyId, schoolOrganizationId, phiDocumentId: documentId, actorUserId },
      db
    );
    if (session) {
      const existing = parseJson(session.override_audit_json, []);
      const next = [...(Array.isArray(existing) ? existing : []), record];
      await db.execute(
        `UPDATE enrollment_packet_processing_sessions
         SET override_audit_json = ?, last_activity_at = NOW(), last_activity_by_user_id = ?, record_version = record_version + 1
         WHERE id = ?`,
        [JSON.stringify(next), Number(actorUserId), session.id]
      );
      await appendProcessingEvent(
        {
          sessionId: session.id,
          clientId,
          agencyId,
          phiDocumentId: documentId,
          actorUserId,
          eventType: 'supervisor_override',
          details: record
        },
        db
      );
    }
  }
  return record;
}

/**
 * Check existing same-agency client records for potential duplicates.
 * Never merges or creates records automatically.
 */
export async function findPotentialDuplicateClients(
  { clientId, excludeClientId, agencyId, firstName = '', lastName = '', dateOfBirth = '', schoolOrganizationId = null },
  db = pool
) {
  const aid = Number(agencyId || 0);
  const cid = Number(clientId || excludeClientId || 0);
  if (!aid) return [];

  const first = String(firstName || '').trim().toLowerCase();
  const last = String(lastName || '').trim().toLowerCase();
  const dob = /^\d{4}-\d{2}-\d{2}$/.test(String(dateOfBirth || '').trim()) ? String(dateOfBirth).trim() : null;
  if (!dob && (!first || !last)) return [];

  const [rows] = await db.execute(
    `SELECT c.id, c.full_name, c.initials, c.identifier_code, c.date_of_birth, c.status,
            c.organization_id, org.name AS organization_name, cs.label AS client_status_label
     FROM clients c
     LEFT JOIN agencies org ON org.id = c.organization_id
     LEFT JOIN client_statuses cs ON cs.id = c.client_status_id
     WHERE c.agency_id = ?
       AND c.id <> ?
       AND UPPER(COALESCE(c.status, '')) NOT IN ('DELETED')
       AND (
         (? IS NOT NULL AND c.date_of_birth = ?)
         OR (? <> '' AND ? <> '' AND LOWER(COALESCE(c.full_name, '')) LIKE ?)
       )
     ORDER BY c.id DESC
     LIMIT 25`,
    [aid, cid, dob, dob, first, last, `%${last}%`]
  );

  const matches = [];
  for (const row of rows || []) {
    const rowName = String(row.full_name || '').trim().toLowerCase();
    const rowDob = row.date_of_birth instanceof Date
      ? row.date_of_birth.toISOString().slice(0, 10)
      : String(row.date_of_birth || '').slice(0, 10);
    const sameDob = !!(dob && rowDob === dob);
    const sameLast = !!(last && rowName.includes(last));
    const sameFirst = !!(first && rowName.includes(first));
    const sameSchool = !!(schoolOrganizationId && Number(row.organization_id) === Number(schoolOrganizationId));

    let matchStrength = null;
    const reasons = [];
    if (sameDob && sameFirst && sameLast) {
      matchStrength = 'high';
      reasons.push('Exact date of birth and matching first/last name');
    } else if (sameDob && (sameLast || sameFirst)) {
      matchStrength = 'medium';
      reasons.push('Same date of birth and partial name match');
    } else if (sameFirst && sameLast) {
      matchStrength = sameSchool ? 'high' : 'medium';
      reasons.push(sameSchool ? 'Same name at the same school' : 'Same first and last name in this agency');
    } else if (sameDob && sameSchool) {
      matchStrength = 'low';
      reasons.push('Same date of birth at the same school');
    }

    if (!matchStrength) continue;
    matches.push({
      id: Number(row.id),
      fullName: row.full_name || null,
      initials: row.initials || null,
      identifierCode: row.identifier_code || null,
      dateOfBirth: rowDob || null,
      status: row.status || null,
      clientStatusLabel: row.client_status_label || null,
      organizationId: Number(row.organization_id) || null,
      organizationName: row.organization_name || null,
      matchStrength,
      reasons
    });
  }

  const order = { high: 0, medium: 1, low: 2 };
  matches.sort((a, b) => order[a.matchStrength] - order[b.matchStrength]);
  return matches.slice(0, 10);
}

/**
 * Enrich pending enrollment client rows with packet processing queue state
 * so Client Management -> New Enrollments can filter out completed packets by default
 * and display receipt date, status, owner, last activity, and exceptions.
 */
export async function enrichPendingClientsWithPacketStatus(clients = [], agencyId, db = pool) {
  const list = Array.isArray(clients) ? clients : [];
  if (!list.length) return list;

  const clientIds = list.map((c) => Number(c.id)).filter((id) => id > 0);
  if (!clientIds.length) return list;
  const placeholders = clientIds.map(() => '?').join(',');

  // Load onboarding_docs_json & school_year/referral_date from clients
  const [clientDocsRows] = await db.execute(
    `SELECT c.id, c.onboarding_docs_json, c.school_year, c.referral_date, c.submission_date, c.status, c.source,
            cs.status_key AS client_status_key
     FROM clients c
     LEFT JOIN client_statuses cs ON cs.id = c.client_status_id
     WHERE c.id IN (${placeholders})`,
    clientIds
  ).catch(() => [[]]);
  const docsByClient = new Map((clientDocsRows || []).map((r) => [Number(r.id), r]));

  // Load latest sessions if table exists
  const sessionsByClient = new Map();
  if (await sessionsTableExists(db)) {
    const [sessionRows] = await db.execute(
      `SELECT s.*,
              CONCAT_WS(' ', au.first_name, au.last_name) AS assigned_user_name,
              CONCAT_WS(' ', lu.first_name, lu.last_name) AS locked_by_user_name,
              CONCAT_WS(' ', cu.first_name, cu.last_name) AS completed_by_user_name
       FROM enrollment_packet_processing_sessions s
       LEFT JOIN users au ON au.id = s.assigned_user_id
       LEFT JOIN users lu ON lu.id = s.locked_by_user_id
       LEFT JOIN users cu ON cu.id = s.completed_by_user_id
       WHERE s.agency_id = ? AND s.client_id IN (${placeholders})
       ORDER BY s.updated_at DESC, s.id DESC`,
      [Number(agencyId), ...clientIds]
    ).catch(() => [[]]);
    for (const s of sessionRows || []) {
      if (!sessionsByClient.has(Number(s.client_id))) {
        sessionsByClient.set(Number(s.client_id), s);
      }
    }
  }

  for (const client of list) {
    const cid = Number(client.id);
    const metaRow = docsByClient.get(cid);
    const docs = parseJson(metaRow?.onboarding_docs_json, {});
    const pp = docs?.paperProcessing || {};
    const session = sessionsByClient.get(cid) || null;
    const isPaper = isPaperPacketClient({
      source: client.source || metaRow?.source,
      status: client.status || metaRow?.status,
      onboarding_docs_json: docs
    }) || Boolean(session);

    if (!isPaper) {
      client.packetProcessing = null;
      client.paperPacket = null;
      continue;
    }

    const queueStatus = deriveQueueStatusFromClientRow(metaRow, session);
    const rawExceptions = session?.exceptions_json
      ? parseJson(session.exceptions_json, [])
      : Array.isArray(pp.exceptions)
        ? pp.exceptions
        : [];
    const activeExceptions = (Array.isArray(rawExceptions) ? rawExceptions : []).filter((e) => !e.resolvedAt);
    const lockActive = !!(
      session?.locked_by_user_id &&
      session?.lock_expires_at &&
      new Date(session.lock_expires_at).getTime() > Date.now()
    );

    client.schoolYear = metaRow?.school_year || null;
    client.referralDate = metaRow?.referral_date || null;
    client.clientStatusKey = metaRow?.client_status_key || null;
    client.packetProcessing = {
      isPaperPacket: true,
      queueStatus,
      documentId: Number(session?.phi_document_id || docs?.paperPacketSource?.documentId || pp.documentId) || null,
      receiptDate: session?.packet_receipt_date || client.submissionDate || (client.createdAt ? String(client.createdAt).slice(0, 10) : null),
      assignedUserId: Number(session?.assigned_user_id || pp.assignedUserId) || null,
      assignedUserName: session?.assigned_user_name || null,
      lockedByUserId: lockActive ? Number(session.locked_by_user_id) : null,
      lockedByUserName: lockActive ? session.locked_by_user_name || null : null,
      lockExpiresAt: lockActive ? session.lock_expires_at : null,
      lastActivityAt: session?.last_activity_at || pp.updatedAt || client.lastActivityAt || client.createdAt || null,
      completedSteps: Array.isArray(pp.completedSteps) ? pp.completedSteps : [],
      exceptionCount: activeExceptions.length,
      exceptions: activeExceptions,
      clinicalReviewRequired: Boolean(session?.clinical_review_required || pp.clinicalReviewRequired),
      insuranceTaskId: Number(session?.insurance_task_id || pp.insuranceHandoff?.taskId) || null,
      insuranceHandoffStatus: session?.insurance_handoff_status || pp.insuranceHandoff?.status || 'not_started',
      processedAt: session?.completed_at || pp.processedAt || null,
      processedByName: session?.completed_by_user_name || null,
      recordVersion: Number(session?.record_version || 1)
    };
    client.paperPacket = {
      ...client.packetProcessing,
      hasPacket: true,
      lockedByName: client.packetProcessing.lockedByUserName
    };
  }

  return list;
}

export async function getProcessingHistory({ clientId, agencyId }, db = pool) {
  const cid = Number(clientId || 0);
  const aid = Number(agencyId || 0);
  if (!cid || !aid) return { session: null, events: [] };
  if (!(await sessionsTableExists(db))) return { session: null, events: [] };

  const [[session]] = await db.execute(
    `SELECT s.*,
            CONCAT_WS(' ', su.first_name, su.last_name) AS started_by_name,
            CONCAT_WS(' ', au.first_name, au.last_name) AS assigned_user_name,
            CONCAT_WS(' ', cu.first_name, cu.last_name) AS completed_by_name
     FROM enrollment_packet_processing_sessions s
     LEFT JOIN users su ON su.id = s.started_by_user_id
     LEFT JOIN users au ON au.id = s.assigned_user_id
     LEFT JOIN users cu ON cu.id = s.completed_by_user_id
     WHERE s.client_id = ? AND s.agency_id = ?
     ORDER BY s.updated_at DESC, s.id DESC
     LIMIT 1`,
    [cid, aid]
  );

  if (!session) return { session: null, events: [] };

  const [events] = await db.execute(
    `SELECT e.id, e.event_type, e.step_key, e.details_json, e.created_at,
            e.actor_user_id, CONCAT_WS(' ', u.first_name, u.last_name) AS actor_name
     FROM enrollment_packet_processing_events e
     LEFT JOIN users u ON u.id = e.actor_user_id
     WHERE e.session_id = ? AND e.agency_id = ?
     ORDER BY e.created_at ASC, e.id ASC
     LIMIT 200`,
    [session.id, aid]
  );

  return {
    session: {
      id: Number(session.id),
      clientId: Number(session.client_id),
      documentId: Number(session.phi_document_id),
      queueStatus: session.queue_status,
      recordVersion: Number(session.record_version || 1),
      startedByUserId: Number(session.started_by_user_id) || null,
      startedByName: session.started_by_name || null,
      startedAt: session.started_at,
      assignedUserId: Number(session.assigned_user_id) || null,
      assignedUserName: session.assigned_user_name || null,
      completedByUserId: Number(session.completed_by_user_id) || null,
      completedByName: session.completed_by_name || null,
      completedAt: session.completed_at,
      lastActivityAt: session.last_activity_at,
      templateId: session.template_id,
      templateVersion: session.template_version,
      packetLocale: session.packet_locale,
      packetReceiptDate: session.packet_receipt_date,
      insuranceTaskId: Number(session.insurance_task_id) || null,
      insuranceHandoffStatus: session.insurance_handoff_status,
      clinicalReviewRequired: Boolean(session.clinical_review_required),
      stepTimestamps: parseJson(session.step_timestamps_json, {}),
      exceptions: parseJson(session.exceptions_json, []),
      provenanceSummary: parseJson(session.provenance_summary_json, {}),
      overrides: parseJson(session.override_audit_json, [])
    },
    events: (events || []).map((e) => ({
      id: Number(e.id),
      eventType: e.event_type,
      stepKey: e.step_key,
      actorUserId: Number(e.actor_user_id) || null,
      actorName: e.actor_name || null,
      details: parseJson(e.details_json, {}),
      createdAt: e.created_at
    }))
  };
}
