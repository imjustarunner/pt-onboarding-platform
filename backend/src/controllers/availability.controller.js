import { canProvideTutoring } from '../utils/providerServiceOfferings.js';
import {prepareAvailabilityServices} from '../services/availabilityServiceScope.service.js';
import { readProviderServices } from '../services/providerServiceOfferings.service.js';
import { allocateOfficeRoom,lockOfficeRequests,unlockOfficeRequests } from '../services/officeRoomAllocation.service.js';
import { runOfficeDecision } from './officeApprovalWorkflow.controller.js';
import {resolveOfficeRequestPreferences,readPreferredRooms} from '../services/officeRequestPreferences.service.js';
import {assertOfficeRequestNotExpired} from '../utils/roomBookingWindow.js';
import {distinctOfficeRequestWindows,insertOfficeRequestWindows,splitPendingOfficeRequest} from '../services/officeRequestWindows.service.js';
import {enrichAvailabilityRoster} from '../services/providerAvailabilityRoster.service.js';
import { requireProviderAvailabilityAccess } from '../services/providerAvailabilityAccess.service.js';
import pool from '../config/database.js';
import config from '../config/config.js';
import User from '../models/User.model.js';
import OfficeLocationAgency from '../models/OfficeLocationAgency.model.js';
import { syncSchoolPortalDayProvider } from '../services/schoolPortalDaySync.service.js';
import { enqueueD11ComplianceEnsure } from '../services/d11Compliance.service.js';
import { mysqlDateTimeForDateHour as mysqlDateTimeForDateHourZoned, toMysqlUtcDateTime } from '../utils/officeEventDateTime.util.js';
import ProviderVirtualWorkingHours from '../models/ProviderVirtualWorkingHours.model.js';
import PublicAppointmentRequest from '../models/PublicAppointmentRequest.model.js';
import ProviderAvailabilityService from '../services/providerAvailability.service.js';
import crypto from 'crypto';
import EmailService from '../services/email.service.js';
import Notification from '../models/Notification.model.js';
import { isPublicProviderFinderFeatureEnabled } from '../services/publicAvailabilityGate.service.js';
import { publicUploadsUrlFromStoredPath } from '../utils/uploads.js';
import OfficeScheduleMaterializer from '../services/officeScheduleMaterializer.service.js';
import { upsertBookingPlanAndMaterialize } from '../services/officeAssignmentOrchestrator.service.js';
import * as officeSlotSeriesService from '../services/officeSlotSeries.service.js';
import { findConflictingPendingOfficeRequest } from '../services/officeRequestSoftHold.service.js';
import OfficeStandingAssignment from '../models/OfficeStandingAssignment.model.js';
import OfficeEvent from '../models/OfficeEvent.model.js';
import { syncOfficeEventsToGoogleBestEffort } from '../services/providerAssignmentGoogleSync.service.js';
import { directIndirectRatioKindFromRatio } from '../utils/directIndirectRatioBands.js';
import {
  normalizeSkillBuilderBlocks,
  totalMinutesForSkillBuilderBlocks,
  SKILL_BUILDER_MINUTES_PER_WEEK,
  replaceProviderSkillBuilderAvailabilityBlocks,
  upsertBiweeklySkillBuilderConfirmations
} from '../services/skillBuilderAvailabilityBlocks.service.js';
import { computeSkillBuilderProgramCreditMinutesPerWeek } from '../services/skillBuilderProgramCredit.service.js';
import {
  parseSchoolRequestNotes,
  scheduleAdjustmentHasChanges,
  hoursChanged,
  slotsChanged,
  dayMoved,
  extractSlotTotal,
  parseHoursRangeToTimes
} from '../utils/schoolRequestNotes.util.js';
import { resolveSchoolOrganizationIdForScheduleAdjustment } from '../utils/schoolScheduleAdjustmentResolve.util.js';
import {
  applyProviderSchoolDayMove,
  demoteUnassignedClientsAfterDayMove,
  vacateProviderSchoolDay
} from '../services/providerSchoolDayMove.service.js';

function parseIntSafe(v) {
  const n = parseInt(v, 10);
  return Number.isFinite(n) ? n : null;
}

function normalizeOfficeRequestRecurrence({ recurrenceRaw, occurrenceCountRaw }) {
  // Keep in sync with officeSlotSeries.normalizeOfficeRequestRecurrence:
  // weekly defaults to open-ended (null count) unless an explicit count is provided.
  return officeSlotSeriesService.normalizeOfficeRequestRecurrence({
    recurrenceRaw,
    occurrenceCountRaw
  });
}

function normalizeYmd(value) {
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) return null;
    return value.toISOString().slice(0, 10);
  }
  const raw = String(value || '').trim();
  const m = raw.match(/^(\d{4}-\d{2}-\d{2})/);
  if (m) return m[1];
  const parsed = new Date(raw);
  if (Number.isNaN(parsed.getTime())) return null;
  return parsed.toISOString().slice(0, 10);
}

function toYmd(d) {
  return new Date(d).toISOString().slice(0, 10);
}

/** mysql2 returns MySQL DATE as a JS Date; String(date) is locale text, not YYYY-MM-DD. */
function sqlDateValueToYmd(v) {
  if (v == null || v === '') return '';
  if (v instanceof Date && !Number.isNaN(v.getTime())) return toYmd(v);
  const s = String(v).trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  const d = new Date(s);
  if (!Number.isNaN(d.getTime())) return toYmd(d);
  return '';
}

function startOfWeekMonday(dateLike) {
  const d = new Date(dateLike || Date.now());
  const day = d.getDay(); // 0=Sun..6=Sat
  const diff = (day === 0 ? -6 : 1) - day; // shift to Monday
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() + diff);
  return d;
}

function addDays(dateLike, days) {
  const d = new Date(dateLike);
  d.setDate(d.getDate() + Number(days || 0));
  return d;
}

function mysqlDateTimeForDateHour(dateYmd, hour24, timeZone = 'America/Denver') {
  return mysqlDateTimeForDateHourZoned(dateYmd, hour24, timeZone);
}

function normalizeMysqlDateTime(value) {
  if (value == null) return '';
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) return '';
    return value.toISOString().slice(0, 19).replace('T', ' ');
  }
  const raw = String(value || '').trim();
  if (!raw) return '';
  if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(raw)) return raw;
  const parsed = new Date(raw);
  if (Number.isNaN(parsed.getTime())) return '';
  return parsed.toISOString().slice(0, 19).replace('T', ' ');
}

function addDaysYmd(ymd, days) {
  const d = new Date(`${String(ymd || '').slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return null;
  d.setUTCDate(d.getUTCDate() + Number(days || 0));
  return d.toISOString().slice(0, 10);
}

function recurrenceStepDays(recurrence) {
  const step = officeSlotSeriesService.stepDaysForRecurrence(recurrence);
  return step > 0 ? step : 7;
}

function hourLabel(hour24) {
  const h = Number(hour24);
  if (!Number.isFinite(h)) return String(hour24 || '');
  const normalized = ((h % 24) + 24) % 24;
  const suffix = normalized >= 12 ? 'PM' : 'AM';
  const hour12 = normalized % 12 || 12;
  return `${hour12}${suffix}`;
}

async function resolveAgencyId(req) {
  const raw = req.query.agencyId ?? req.body?.agencyId ?? req.user?.agencyId ?? null;
  const agencyId = parseIntSafe(raw);
  if (agencyId) return agencyId;
  try {
    const agencies = await User.getAgencies(req.user.id);
    const first = agencies?.[0]?.id ? Number(agencies[0].id) : null;
    return first || null;
  } catch {
    return null;
  }
}

async function requireAgencyMembership(req, res, agencyId) {
  if (!agencyId) {
    res.status(400).json({ error: { message: 'agencyId is required' } });
    return false;
  }
  if (['super_admin', 'superadmin'].includes(req.user?.role)) return true;
  const [rows] = await pool.execute(
    `SELECT 1 FROM user_agencies WHERE user_id = ? AND agency_id = ? LIMIT 1`,
    [req.user.id, agencyId]
  );
  if (!rows?.[0]) {
    res.status(403).json({ error: { message: 'Access denied' } });
    return false;
  }
  return true;
}

async function isUserSupervised({ providerId, agencyId }) {
  const [rows] = await pool.execute(
    `SELECT 1
     FROM supervisor_assignments
     WHERE supervisee_id = ? AND agency_id = ?
     LIMIT 1`,
    [providerId, agencyId]
  );
  return !!rows?.[0];
}

async function isSupervisorOfProvider({ supervisorId, providerId, agencyId }) {
  const [rows] = await pool.execute(
    `SELECT 1
     FROM supervisor_assignments
     WHERE supervisor_id = ? AND supervisee_id = ? AND agency_id = ?
     LIMIT 1`,
    [supervisorId, providerId, agencyId]
  );
  return !!rows?.[0];
}

const canManageAvailability = (role) => {
  const r = String(role || '').toLowerCase();
  return r === 'super_admin' || r === 'admin' || r === 'support' || r === 'clinical_practice_assistant' || r === 'provider_plus' || r === 'staff';
};

const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const WEEKDAY_SET = new Set(['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday']);
const SCHOOL_REQUEST_KINDS = new Set(['additional_hours', 'schedule_adjustment']);

function normalizeSchoolRequestKind(value) {
  const kind = String(value || 'additional_hours').trim().toLowerCase();
  return SCHOOL_REQUEST_KINDS.has(kind) ? kind : 'additional_hours';
}
const WEEKEND_SET = new Set(['Saturday', 'Sunday']);

function canViewAvailabilityDashboard(role) {
  const r = String(role || '').toLowerCase();
  return canManageAvailability(r) || r === 'schedule_manager' || r === 'supervisor';
}

function buildProviderFinderPublicUrl({ agencyId, key }) {
  const rawBase = String(
    process.env.FRONTEND_URL ||
    process.env.APP_BASE_URL ||
    process.env.CORS_ORIGIN ||
    'http://localhost:5173'
  ).trim();
  const base = rawBase.replace(/\/+$/, '');
  const qs = key ? `?key=${encodeURIComponent(String(key))}` : '';
  return `${base}/find-provider/${Number(agencyId)}${qs}`;
}

function mysqlDateTimeToIso(value) {
  const s = String(value || '').trim();
  if (!s) return null;
  const parsed = new Date(s.includes('T') ? s : `${s.replace(' ', 'T')}Z`);
  if (Number.isNaN(parsed.getTime())) return null;
  return parsed.toISOString();
}

function dayNameFromDateLike(value) {
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return null;
  const names = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  return names[d.getUTCDay()] || null;
}

async function ensureClientProviderLinkedForRequest({ requestRow, actorUserId }) {
  const providerUserId = Number(requestRow?.provider_id || 0);
  const clientId = Number(requestRow?.created_client_id || requestRow?.matched_client_id || 0);
  if (!providerUserId || !clientId) return;

  const [clientRows] = await pool.execute(
    `SELECT id, organization_id
     FROM clients
     WHERE id = ?
     LIMIT 1`,
    [clientId]
  );
  const client = clientRows?.[0] || null;
  if (!client) return;

  const { assertNewProviderCoverageAdmission } = await import('../services/clientCoverageAdmission.service.js');
  await assertNewProviderCoverageAdmission(clientId, providerUserId);

  const serviceDay = dayNameFromDateLike(mysqlDateTimeToIso(requestRow?.requested_start_at) || requestRow?.requested_start_at);
  await pool.execute(
    `UPDATE clients
     SET provider_id = ?,
         updated_by_user_id = ?,
         last_activity_at = CURRENT_TIMESTAMP
     WHERE id = ?`,
    [providerUserId, actorUserId || null, clientId]
  );

  if (!Number(client.organization_id || 0)) return;
  try {
    await pool.execute(
      `UPDATE client_provider_assignments
       SET is_active = FALSE,
           updated_by_user_id = ?,
           updated_at = CURRENT_TIMESTAMP
       WHERE client_id = ?
         AND organization_id = ?
         AND provider_user_id <> ?`,
      [actorUserId || null, clientId, Number(client.organization_id), providerUserId]
    );

    await pool.execute(
      `INSERT INTO client_provider_assignments
        (client_id, organization_id, provider_user_id, service_day, is_active, created_by_user_id, updated_by_user_id)
       VALUES (?, ?, ?, ?, TRUE, ?, ?)
       ON DUPLICATE KEY UPDATE
         service_day = VALUES(service_day),
         is_active = TRUE,
         updated_by_user_id = VALUES(updated_by_user_id),
         updated_at = CURRENT_TIMESTAMP`,
      [clientId, Number(client.organization_id), providerUserId, serviceDay || null, actorUserId || null, actorUserId || null]
    );
  } catch (e) {
    const msg = String(e?.message || '');
    const missing =
      msg.includes("doesn't exist") ||
      msg.includes('ER_NO_SUCH_TABLE') ||
      msg.includes('Unknown column') ||
      msg.includes('ER_BAD_FIELD_ERROR');
    if (!missing) throw e;
  }
}

/**
 * Map public booking subject_area strings onto Learning OS subject keys.
 */
function mapSubjectAreaToKey(subjectArea) {
  const raw = String(subjectArea || '').trim().toLowerCase();
  if (!raw) return null;
  if (raw.includes('read')) return 'reading';
  if (raw.includes('writ') || raw.includes('spell')) return 'writing';
  if (raw.includes('algebra')) return 'algebra';
  if (raw.includes('math')) return 'mathematics';
  if (raw.includes('science')) return 'science';
  if (raw.includes('study') || raw.includes('executive')) return 'study_skills';
  if (raw.includes('test') || raw.includes('sat') || raw.includes('act')) return 'test_prep';
  if (raw.includes('homework')) return 'homework_support';
  return 'homework_support';
}

/**
 * Find or create a "Private Tutoring" learning_program_class for the provider,
 * then create a learning_class_session for the individual booking.
 * Returns the new session ID, or null on failure.
 */
async function createTutoringSessionForPublicRequest({ requestRow, linkedOfficeEventId, agencyId, actorUserId }) {
  const providerId = Number(requestRow?.provider_id || 0);
  const clientId = Number(requestRow?.created_client_id || requestRow?.matched_client_id || 0) || null;
  if (!providerId || !agencyId) return null;

  const startWall = toMysqlUtcDateTime(requestRow?.requested_start_at);
  const modality = String(requestRow?.modality || 'VIRTUAL').toUpperCase();
  const subjectArea = String(requestRow?.subject_area || '').trim() || null;
  const gradeLevel = String(requestRow?.client_grade_level || '').trim() || null;

  // Step 1: Find or create a "Private Tutoring" class for this provider in this agency.
  // Uses a deterministic marker: class_code = 'private_tutoring_{providerId}'
  const classCode = `private_tutoring_${providerId}`;
  let classId = null;

  const [existingClass] = await pool.execute(
    `SELECT id FROM learning_program_classes
     WHERE organization_id = ? AND class_code = ? AND is_active = TRUE
     LIMIT 1`,
    [agencyId, classCode]
  );

  if (existingClass?.[0]) {
    classId = Number(existingClass[0].id);
  } else {
    const [classResult] = await pool.execute(
      `INSERT INTO learning_program_classes
         (organization_id, class_name, class_code, delivery_mode, status, is_active, created_by_user_id)
       VALUES (?, ?, ?, 'individual', 'active', TRUE, ?)`,
      [agencyId, `Private Tutoring – Provider #${providerId}`, classCode, actorUserId || null]
    );
    classId = Number(classResult.insertId);

    // Add provider as a class member
    try {
      await pool.execute(
        `INSERT INTO learning_class_provider_memberships
           (learning_class_id, provider_user_id, membership_status, created_by_user_id)
         VALUES (?, ?, 'active', ?)
         ON DUPLICATE KEY UPDATE membership_status = 'active', updated_at = CURRENT_TIMESTAMP`,
        [classId, providerId, actorUserId || null]
      );
    } catch {
      // membership table may have constraints — non-fatal
    }
  }

  if (!classId) return null;

  // Step 2: Create the individual session
  const deliveryContext = modality === 'IN_PERSON' ? 'in_person' : 'virtual';
  const titleParts = ['Tutoring Session'];
  if (subjectArea) titleParts.push(`– ${subjectArea}`);
  if (gradeLevel) titleParts.push(`(${gradeLevel})`);
  const title = titleParts.join(' ');

  const [sessionResult] = await pool.execute(
    `INSERT INTO learning_class_sessions
       (learning_class_id, title, mode, session_subtype, delivery_context, starts_at,ends_at,
        provider_user_id, office_event_id, created_by_user_id)
     VALUES (?, ?, 'individual', 'tutoring', ?, ?, ?, ?, ?, ?)`,
    [
      classId,
      title,
      deliveryContext,
      startWall || null,
      requestRow.requested_end_at || null,
      providerId,
      linkedOfficeEventId || null,
      actorUserId || null
    ]
  );
  const sessionId = Number(sessionResult.insertId);
  if (!sessionId) return null;

  // Bind the individual visit before adding the reusable class membership.
  if (clientId) {
    await pool.execute('INSERT IGNORE INTO tutoring_session_clients(session_id,client_id) VALUES (?,?)',[sessionId,clientId]);
    try {
      await pool.execute(
        `INSERT INTO learning_class_client_memberships
           (learning_class_id, client_id, membership_status, created_by_user_id)
         VALUES (?, ?, 'active', ?)
         ON DUPLICATE KEY UPDATE membership_status = 'active', updated_at = CURRENT_TIMESTAMP`,
        [classId, clientId, actorUserId || null]
      );
    } catch {
      // non-fatal
    }

    // Learning OS: enroll subject track when subject_area present
    try {
      const { enrollStudentSubject, StudentSubject } = await import('../services/tutoringLearningOs.service.js');
      const subjectKey = mapSubjectAreaToKey(subjectArea);
      if (subjectKey) {
        const existing = await StudentSubject.listByClient(clientId, { agencyId });
        let subject = existing.find((s) => s.subject_key === subjectKey && !['completed', 'discharged'].includes(s.status));
        if (!subject) {
          subject = await enrollStudentSubject(
            {
              agencyId,
              clientId,
              subjectKey,
              schoolGrade: gradeLevel,
              reasonForTutoring: requestRow?.notes || null,
              primaryTutorUserId: providerId,
              status: 'baseline_needed'
            },
            actorUserId
          );
        }
        if (subject?.id) {
          await pool.execute(
            `UPDATE learning_class_sessions SET student_subject_id = ? WHERE id = ?`,
            [subject.id, sessionId]
          ).catch(() => null);
        }
      }
    } catch (enrollErr) {
      console.warn('[createTutoringSessionForPublicRequest] subject enroll failed:', enrollErr?.message);
    }
  }

  // Step 4: Build session URL and notify provider + guardian(s)
  try {
    const [agencyRows] = await pool.execute(
      `SELECT slug FROM agencies WHERE id = ? LIMIT 1`,
      [agencyId]
    );
    const slug = agencyRows?.[0]?.slug || null;
    const sessionUrl = slug
      ? `/${slug}/tutoring-session/${sessionId}`
      : (modality === 'IN_PERSON' ? `/in-person-tutoring-session/${sessionId}` : `/tutoring-session/${sessionId}`);

    const clientName = String(requestRow?.client_name || 'Student').trim();
    const timeLabel = startWall
      ? new Date(startWall.replace(' ', 'T') + 'Z').toLocaleString('en-US', {
          weekday: 'short', month: 'short', day: 'numeric',
          hour: 'numeric', minute: '2-digit', hour12: true
        })
      : 'the scheduled time';

    const notifPayload = {
      type: 'tutoring_session_scheduled',
      severity: 'info',
      agencyId: Number(agencyId),
      relatedEntityType: 'learning_class_session',
      relatedEntityId: sessionId,
      ...(actorUserId ? { actorUserId } : { actorSource: 'System' })
    };

    // Notify provider
    await Notification.create({
      ...notifPayload,
      title: 'Tutoring session confirmed',
      message: `Your tutoring session with ${clientName} on ${timeLabel} is confirmed. Launch at: ${sessionUrl}`,
      userId: providerId
    });

    // Notify guardian(s) — collect from created_guardian_user_id (new client)
    // and from client_guardians table (existing client)
    const guardianUserIds = new Set();
    const createdGuardianId = Number(requestRow?.created_guardian_user_id || 0);
    if (createdGuardianId) guardianUserIds.add(createdGuardianId);

    if (clientId) {
      try {
        const [guardianRows] = await pool.execute(
          `SELECT guardian_user_id FROM client_guardians
           WHERE client_id = ? AND access_enabled = TRUE`,
          [clientId]
        );
        for (const g of guardianRows || []) {
          const gid = Number(g.guardian_user_id || 0);
          if (gid) guardianUserIds.add(gid);
        }
      } catch {
        // client_guardians table may not exist on all deploys
      }
    }

    for (const guardianId of guardianUserIds) {
      try {
        await Notification.create({
          ...notifPayload,
          title: 'Tutoring session scheduled',
          message: `A tutoring session for ${clientName} has been scheduled on ${timeLabel}. View it in the guardian portal.`,
          userId: guardianId
        });
      } catch {
        // non-fatal per-guardian
      }

      // Send email if configured
      if (EmailService.isConfigured()) {
        try {
          const [gUserRows] = await pool.execute(
            `SELECT email, first_name FROM users WHERE id = ? LIMIT 1`,
            [guardianId]
          );
          const guardianEmail = String(gUserRows?.[0]?.email || '').trim();
          const guardianFirstName = String(gUserRows?.[0]?.first_name || 'Guardian').trim();
          if (guardianEmail) {
            await EmailService.send({
              to: guardianEmail,
              subject: `Tutoring session confirmed for ${clientName}`,
              text: `Hi ${guardianFirstName},\n\nA tutoring session for ${clientName} has been confirmed for ${timeLabel}.\n\nYou can view upcoming sessions in your guardian portal.\n\nThank you.`,
              html: `<p>Hi ${guardianFirstName},</p><p>A tutoring session for <strong>${clientName}</strong> has been confirmed for <strong>${timeLabel}</strong>.</p><p>You can view upcoming sessions in your <a href="${sessionUrl}">guardian portal</a>.</p><p>Thank you.</p>`
            });
          }
        } catch {
          // non-fatal email
        }
      }
    }
  } catch {
    // non-fatal notification block
  }

  return sessionId;
}

/**
 * Find the ASSIGNED_AVAILABLE office_event for the provider at the exact requested time
 * and mark it ASSIGNED_BOOKED (with named lock to prevent double-booking).
 * Returns the booked event ID, or null if no matching available event was found.
 */
async function bookOfficeEventForPublicRequest({ requestRow, actorUserId }) {
  const providerId = Number(requestRow?.provider_id || 0);
  if (!providerId) return null;

  const startWall = String(requestRow?.requested_start_at || '').slice(0, 19);
  const endWall = String(requestRow?.requested_end_at || '').slice(0, 19);
  if (!startWall || !endWall) return null;

  // Find the matching ASSIGNED_AVAILABLE office event for this provider at this exact time
  const [rows] = await pool.execute(
    `SELECT e.id
     FROM office_events e
     WHERE e.assigned_provider_id = ?
       AND e.start_at = ?
       AND e.end_at = ?
       AND UPPER(COALESCE(e.slot_state, '')) = 'ASSIGNED_AVAILABLE'
       AND (e.status IS NULL OR UPPER(e.status) NOT IN ('CANCELLED', 'RELEASED'))
     LIMIT 1`,
    [providerId, startWall, endWall]
  );

  const eventId = Number(rows?.[0]?.id || 0);
  if (!eventId) return null;

  // Named lock prevents concurrent approvals from double-booking the same slot
  const lockName = `office_slot_${eventId}`;
  const [[lockRow]] = await pool.execute(`SELECT GET_LOCK(?, 5) AS acquired`, [lockName]);
  if (!lockRow?.acquired) return null;

  try {
    // Re-check state inside the lock
    const [[check]] = await pool.execute(
      `SELECT id, slot_state FROM office_events WHERE id = ? LIMIT 1`,
      [eventId]
    );
    if (!check || String(check.slot_state || '').toUpperCase() !== 'ASSIGNED_AVAILABLE') return null;

    const clientId = Number(requestRow?.created_client_id || requestRow?.matched_client_id || 0) || null;
    const rawModality = String(requestRow?.modality || 'IN_PERSON').toUpperCase();
    const serviceType = String(requestRow?.service_type || '').toLowerCase();
    const modality = rawModality === 'VIRTUAL' ? 'TELEHEALTH' : 'IN_PERSON';

    await OfficeEvent.markBooked({
      eventId,
      bookedProviderId: providerId,
      modality,
      appointmentTypeCode: 'SESSION',
      appointmentSubtypeCode: serviceType === 'tutoring' ? 'TUTORING' : null,
      serviceCode: serviceType === 'tutoring' ? 'TUTORING' : null
    });

    // Link the client to this event if we have one
    if (clientId) {
      try {
        await OfficeEvent.setContextLinkage({ eventId, clientId });
      } catch {
        // setContextLinkage may not exist on older builds — non-fatal
      }
    }

    return eventId;
  } finally {
    await pool.execute(`SELECT RELEASE_LOCK(?)`, [lockName]);
  }
}

async function requestStillAvailable({ agencyId, requestRow }) {
  const providerId = Number(requestRow?.provider_id || 0);
  if (!providerId) return false;
  const startIso = mysqlDateTimeToIso(requestRow?.requested_start_at);
  const endIso = mysqlDateTimeToIso(requestRow?.requested_end_at);
  if (!startIso || !endIso) return false;
  const weekStart = startOfWeekMonday(new Date(startIso)).toISOString().slice(0, 10);
  const intakeOnly = String(requestRow?.booking_mode || '').toUpperCase() !== 'CURRENT_CLIENT';
  const modality = String(requestRow?.modality || '').toUpperCase();
  const availability = await ProviderAvailabilityService.computeWeekAvailability({
    agencyId,
    providerId,
    weekStartYmd: weekStart,
    includeGoogleBusy: true,
    externalCalendarIds: [],
    slotMinutes: 60,
    intakeOnly
  });
  const list = modality === 'VIRTUAL' ? (availability.virtualSlots || []) : (availability.inPersonSlots || []);
  const wanted = `${startIso}|${endIso}`;
  return list.some((s) => `${s.startAt}|${s.endAt}` === wanted);
}

async function sendPublicRequestDecisionNotifications({ agencyId, requestRow, status, actorUserId, linkedOfficeEventId = null }) {
  const st = String(status || '').toUpperCase();
  if (!['APPROVED', 'DECLINED', 'CANCELLED'].includes(st)) return;

  const providerId = Number(requestRow?.provider_id || 0);
  const [providerRows] = await pool.execute(
    `SELECT id, first_name, last_name, email
     FROM users
     WHERE id = ?
     LIMIT 1`,
    [providerId]
  );
  const provider = providerRows?.[0] || null;
  const [agencyRows] = await pool.execute(
    `SELECT id, name
     FROM agencies
     WHERE id = ?
     LIMIT 1`,
    [agencyId]
  );
  const agencyName = String(agencyRows?.[0]?.name || `Agency ${agencyId}`);
  const clientName = String(requestRow?.client_name || 'Client').trim();
  const start = mysqlDateTimeToIso(requestRow?.requested_start_at) || requestRow?.requested_start_at;
  const end = mysqlDateTimeToIso(requestRow?.requested_end_at) || requestRow?.requested_end_at;
  const timeLabel = start && end ? `${new Date(start).toLocaleString()} - ${new Date(end).toLocaleTimeString()}` : 'requested time';
  const modality = String(requestRow?.modality || '').toUpperCase() === 'VIRTUAL' ? 'Virtual' : 'In-Person';
  const statusLabel = st === 'APPROVED' ? 'approved' : st === 'DECLINED' ? 'declined' : 'cancelled';

  try {
    const bookedSuffix = st === 'APPROVED' && linkedOfficeEventId
      ? ' The office slot has been booked automatically.'
      : '';
    await Notification.create({
      type: 'program_reminder',
      severity: st === 'APPROVED' ? 'info' : 'warning',
      title: `Public appointment request ${statusLabel}`,
      message: `${clientName} (${modality}) for ${timeLabel} has been ${statusLabel}.${bookedSuffix}`,
      userId: provider?.id || null,
      agencyId: Number(agencyId),
      relatedEntityType: linkedOfficeEventId ? 'office_event' : 'public_appointment_request',
      relatedEntityId: linkedOfficeEventId || Number(requestRow?.id || 0) || null,
      ...(actorUserId ? { actorUserId } : { actorSource: 'System' })
    });
  } catch {
    // non-blocking
  }

  if (!EmailService.isConfigured()) return;
  const providerName = `${provider?.first_name || ''} ${provider?.last_name || ''}`.trim() || `Provider #${providerId}`;
  const subject = `Public appointment request ${statusLabel} - ${agencyName}`;
  const text = [
    `Provider: ${providerName}`,
    `Client: ${clientName}`,
    `Modality: ${modality}`,
    `Time: ${timeLabel}`,
    `Status: ${st}`,
    '',
    `Agency: ${agencyName}`
  ].join('\n');
  const html = `
    <div style="font-family: Arial, sans-serif; line-height: 1.5;">
      <p><strong>Provider:</strong> ${providerName}</p>
      <p><strong>Client:</strong> ${clientName}</p>
      <p><strong>Modality:</strong> ${modality}</p>
      <p><strong>Time:</strong> ${timeLabel}</p>
      <p><strong>Status:</strong> ${st}</p>
      <p><strong>Agency:</strong> ${agencyName}</p>
    </div>
  `.trim();

  const recipients = [String(requestRow?.client_email || '').trim(), String(provider?.email || '').trim()]
    .filter(Boolean);
  for (const to of recipients) {
    try {
      // eslint-disable-next-line no-await-in-loop
      await EmailService.sendEmail({
        to,
        subject,
        text,
        html,
        fromName: process.env.GOOGLE_WORKSPACE_FROM_NAME || 'People Operations',
        fromAddress: process.env.GOOGLE_WORKSPACE_FROM_ADDRESS || process.env.GOOGLE_WORKSPACE_DEFAULT_FROM || null,
        replyTo: process.env.GOOGLE_WORKSPACE_REPLY_TO || null,
        source: 'auto',
        agencyId: Number(agencyId),
        actorUserId: actorUserId || null
      });
    } catch {
      // best-effort
    }
  }
}

function weekdayIntFromDayName(dayName) {
  const d = normalizeDayName(dayName);
  if (!d) return null;
  const idx = DAY_NAMES.indexOf(d);
  return idx >= 0 ? idx : null;
}

function dayNameFromWeekdayInt(weekday) {
  const n = Number(weekday);
  if (!Number.isInteger(n) || n < 0 || n > 6) return null;
  return DAY_NAMES[n] || null;
}

function minutesBetween(startHHMMSS, endHHMMSS) {
  const s = String(startHHMMSS || '');
  const e = String(endHHMMSS || '');
  const m1 = s.match(/^(\d{2}):(\d{2}):\d{2}$/);
  const m2 = e.match(/^(\d{2}):(\d{2}):\d{2}$/);
  if (!m1 || !m2) return 0;
  const a = Number(m1[1]) * 60 + Number(m1[2]);
  const b = Number(m2[1]) * 60 + Number(m2[2]);
  return b > a ? b - a : 0;
}

async function getSkillBuilderEligibility(providerId) {
  try {
    const [rows] = await pool.execute(`SELECT skill_builder_eligible FROM users WHERE id = ? LIMIT 1`, [providerId]);
    const v = rows?.[0]?.skill_builder_eligible;
    return v === true || v === 1 || v === '1';
  } catch (e) {
    // Migration may not be applied yet.
    if (e?.code === 'ER_BAD_FIELD_ERROR' || e?.code === 'ER_NO_SUCH_TABLE') return false;
    throw e;
  }
}

async function getSkillBuilderCoordinatorAccess(userId) {
  try {
    const [rows] = await pool.execute(
      `SELECT has_skill_builder_coordinator_access FROM users WHERE id = ? LIMIT 1`,
      [userId]
    );
    const v = rows?.[0]?.has_skill_builder_coordinator_access;
    return v === true || v === 1 || v === '1';
  } catch (e) {
    // Migration may not be applied yet.
    if (e?.code === 'ER_BAD_FIELD_ERROR' || e?.code === 'ER_NO_SUCH_TABLE') return false;
    throw e;
  }
}

async function canAccessSkillBuilderAdmin(req) {
  return canManageAvailability(req.user?.role) || (await getSkillBuilderCoordinatorAccess(req.user?.id));
}

/**
 * Load per-agency Skill Builder settings from `agency_skill_builder_settings`.
 * Returns defaults when no row exists or the table hasn't been migrated yet.
 */
async function getAgencySkillBuilderSettings(agencyId) {
  // School-year biweekly force-confirm ended after May; default OFF unless an agency opts back in.
  const defaults = { forceConfirmEnabled: false, requiredHoursPerWeek: 6 };
  try {
    const [rows] = await pool.execute(
      `SELECT force_confirm_enabled, required_hours_per_week
       FROM agency_skill_builder_settings
       WHERE agency_id = ?
       LIMIT 1`,
      [agencyId]
    );
    const row = rows?.[0];
    if (!row) return defaults;
    return {
      forceConfirmEnabled:
        row.force_confirm_enabled === true ||
        row.force_confirm_enabled === 1 ||
        row.force_confirm_enabled === '1',
      requiredHoursPerWeek: Number.isFinite(Number(row.required_hours_per_week))
        ? Math.max(1, Number(row.required_hours_per_week))
        : 6
    };
  } catch {
    // Return defaults on any error (table not migrated yet, permissions, etc.)
    return defaults;
  }
}

/**
 * Affiliated orgs under an agency (for Skill Builders scope), including branding fields
 * so dashboards can show per-program icons (master org icon, program overview icon, logos).
 */
async function loadAffiliatedOrganizationsWithBranding(agencyId) {
  let hasIconId = false;
  let hasProgramOverviewIcon = false;
  let hasLogoPath = false;
  let hasAffiliatedAgencyId = false;
  try {
    const [cols] = await pool.execute(
      "SELECT COLUMN_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'agencies' AND COLUMN_NAME IN ('icon_id','program_overview_icon_id','logo_path','affiliated_agency_id')"
    );
    const names = new Set((cols || []).map((c) => c.COLUMN_NAME));
    hasIconId = names.has('icon_id');
    hasProgramOverviewIcon = names.has('program_overview_icon_id');
    hasLogoPath = names.has('logo_path');
    hasAffiliatedAgencyId = names.has('affiliated_agency_id');
  } catch {
    hasIconId = false;
    hasProgramOverviewIcon = false;
    hasLogoPath = false;
    hasAffiliatedAgencyId = false;
  }

  let selectSql =
    'child.id, child.name, child.official_name, child.organization_type, child.slug, child.logo_url';
  if (hasLogoPath) selectSql += ', child.logo_path';
  if (hasIconId) {
    selectSql += ', master_i.file_path AS icon_file_path, master_i.id AS icon_id';
  }
  if (hasProgramOverviewIcon) {
    selectSql += ', pov_i.file_path AS program_overview_icon_path, pov_i.id AS program_overview_icon_id';
  }

  const joins = [
    hasIconId ? 'LEFT JOIN icons master_i ON child.icon_id = master_i.id' : null,
    hasProgramOverviewIcon ? 'LEFT JOIN icons pov_i ON child.program_overview_icon_id = pov_i.id' : null
  ]
    .filter(Boolean)
    .join('\n       ');

  /**
   * Only orgs with an *active* organization_affiliations row for this agency.
   * Do not use `child.affiliated_agency_id = agencyId` here — many schools point at a parent
   * agency that way without being Skill Builders “program workspace” orgs, which blew up
   * the program dropdown with every school in the district.
   */
  const affiliationFilter = 'oa.organization_id IS NOT NULL';
  const queryParams = [agencyId];
  const [rows] = await pool.execute(
    `SELECT DISTINCT ${selectSql}
     FROM agencies child
     INNER JOIN organization_affiliations oa
       ON oa.organization_id = child.id
      AND oa.agency_id = ?
      AND oa.is_active = TRUE
     ${joins}
     WHERE ${affiliationFilter}
       AND LOWER(COALESCE(child.organization_type, '')) IN ('program', 'learning')
       AND (child.is_archived = FALSE OR child.is_archived IS NULL)
       AND (child.is_active = TRUE OR child.is_active IS NULL)
     ORDER BY child.name ASC, child.id ASC`,
    queryParams
  );

  return (rows || []).map((r) => {
    const rawName = String(r.name || '').trim();
    const officialName = r.official_name != null ? String(r.official_name).trim() : '';
    const base = {
      id: Number(r.id),
      name: officialName || rawName || `Organization ${r.id}`,
      organizationType: String(r.organization_type || 'school').toLowerCase(),
      slug: r.slug != null && String(r.slug).trim() ? String(r.slug).trim().toLowerCase() : null,
      logo_url: r.logo_url != null ? String(r.logo_url) : null
    };
    if (hasLogoPath) base.logo_path = r.logo_path != null ? String(r.logo_path) : null;
    if (hasIconId) {
      base.icon_file_path = r.icon_file_path != null ? String(r.icon_file_path) : null;
      base.icon_id = r.icon_id != null ? Number(r.icon_id) : null;
    }
    if (hasProgramOverviewIcon) {
      base.program_overview_icon_path =
        r.program_overview_icon_path != null ? String(r.program_overview_icon_path) : null;
      base.program_overview_icon_id =
        r.program_overview_icon_id != null ? Number(r.program_overview_icon_id) : null;
    }
    return base;
  });
}

export const listSkillBuildersScopeOptions = async (req, res, next) => {
  try {
    const allowed = await canAccessSkillBuilderAdmin(req);
    if (!allowed) return res.status(403).json({ error: { message: 'Access denied' } });

    const selectedAgencyId = parseIntSafe(req.query.agencyId ?? req.body?.agencyId ?? null);
    const role = String(req.user?.role || '').toLowerCase();
    let agencies = [];

    if (role === 'super_admin') {
      const [rows] = await pool.execute(
        `SELECT id, name, organization_type
         FROM agencies
         WHERE (is_archived = FALSE OR is_archived IS NULL)
           AND (is_active = TRUE OR is_active IS NULL)
           AND LOWER(COALESCE(organization_type, 'agency')) = 'agency'
         ORDER BY name ASC, id ASC`
      );
      agencies = (rows || []).map((r) => ({
        id: Number(r.id),
        name: String(r.name || '').trim() || `Agency ${r.id}`,
        organizationType: String(r.organization_type || 'agency').toLowerCase()
      }));
    } else {
      const [rows] = await pool.execute(
        `SELECT DISTINCT a.id, a.name, a.organization_type
         FROM user_agencies ua
         JOIN agencies member_org ON member_org.id = ua.agency_id
         LEFT JOIN organization_affiliations oa
           ON oa.organization_id = member_org.id
          AND oa.is_active = TRUE
         JOIN agencies a
           ON a.id = CASE
             WHEN LOWER(COALESCE(member_org.organization_type, 'agency')) = 'agency' THEN member_org.id
             ELSE oa.agency_id
           END
         WHERE ua.user_id = ?
           AND (a.is_archived = FALSE OR a.is_archived IS NULL)
           AND (a.is_active = TRUE OR a.is_active IS NULL)
           AND LOWER(COALESCE(a.organization_type, 'agency')) = 'agency'
         ORDER BY a.name ASC, a.id ASC`,
        [req.user.id]
      );
      agencies = (rows || []).map((r) => ({
        id: Number(r.id),
        name: String(r.name || '').trim() || `Agency ${r.id}`,
        organizationType: String(r.organization_type || 'agency').toLowerCase()
      }));
    }

    let agencyId = selectedAgencyId || null;
    if (!agencyId && agencies.length > 0) agencyId = Number(agencies[0].id) || null;

    const agencySet = new Set(agencies.map((a) => Number(a.id)).filter((n) => Number.isInteger(n) && n > 0));
    if (agencyId && !agencySet.has(Number(agencyId))) {
      if (role !== 'super_admin') return res.status(403).json({ error: { message: 'Access denied' } });
      // Super admins may pass any agency; include it in scope list if valid.
      const [rows] = await pool.execute(
        `SELECT id, name, organization_type
         FROM agencies
         WHERE id = ?
           AND (is_archived = FALSE OR is_archived IS NULL)
           AND (is_active = TRUE OR is_active IS NULL)
         LIMIT 1`,
        [agencyId]
      );
      const row = rows?.[0];
      if (row) {
        agencies.push({
          id: Number(row.id),
          name: String(row.name || '').trim() || `Agency ${row.id}`,
          organizationType: String(row.organization_type || 'agency').toLowerCase()
        });
      }
    }

    let organizations = [];
    if (agencyId) {
      organizations = await loadAffiliatedOrganizationsWithBranding(agencyId);
    }

    res.json({
      ok: true,
      agencyId: agencyId || null,
      agencies,
      organizations
    });
  } catch (e) {
    next(e);
  }
};

function normalizeDayName(d) {
  const s = String(d || '').trim();
  const canonical = DAY_NAMES.find((x) => x.toLowerCase() === s.toLowerCase());
  return canonical || null;
}

function normalizeBlockType(t) {
  const s = String(t || '').trim().toUpperCase();
  if (s === 'AFTER_SCHOOL') return 'AFTER_SCHOOL';
  if (s === 'WEEKEND') return 'WEEKEND';
  if (s === 'CUSTOM') return 'CUSTOM';
  return null;
}

function normalizeTimeHHMM(v) {
  const s = String(v || '').trim();
  if (!/^\d{1,2}:\d{2}$/.test(s)) return null;
  const [h, m] = s.split(':').map((x) => parseInt(x, 10));
  if (!(h >= 0 && h <= 23 && m >= 0 && m <= 59)) return null;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:00`;
}

export const getMyAvailabilityPending = async (req, res, next) => {
  try {
    const agencyId = await resolveAgencyId(req);
    if (!(await requireAgencyMembership(req, res, agencyId))) return;
    const providerId = req.user.id;

    const [officeReqRows] = await pool.execute(
      `SELECT *
       FROM provider_office_availability_requests
       WHERE agency_id = ? AND provider_id = ? AND status = 'PENDING'
       ORDER BY created_at DESC`,
      [agencyId, providerId]
    );
    const officeReqs = [];
    for (const r of officeReqRows || []) {
      const [slotRows] = await pool.execute(
        `SELECT weekday, start_hour, end_hour
         FROM provider_office_availability_request_slots
         WHERE request_id = ?
         ORDER BY weekday ASC, start_hour ASC`,
        [r.id]
      );
      officeReqs.push({
        id: r.id,
        preferredOfficeIds: r.preferred_office_ids_json ? JSON.parse(r.preferred_office_ids_json) : [],
        notes: r.notes || '',
        createdAt: r.created_at,
        slots: (slotRows || []).map((s) => ({ weekday: s.weekday, startHour: s.start_hour, endHour: s.end_hour }))
      });
    }

    const [schoolReqRows] = await pool.execute(
      `SELECT *
       FROM provider_school_availability_requests
       WHERE agency_id = ? AND provider_id = ? AND status = 'PENDING' AND request_kind = 'additional_hours'
       ORDER BY created_at DESC`,
      [agencyId, providerId]
    );
    const schoolReqs = [];
    for (const r of schoolReqRows || []) {
      const [blockRows] = await pool.execute(
        `SELECT day_of_week, block_type, start_time, end_time
         FROM provider_school_availability_request_blocks
         WHERE request_id = ?
         ORDER BY FIELD(day_of_week,'Monday','Tuesday','Wednesday','Thursday','Friday','Saturday','Sunday'), start_time ASC`,
        [r.id]
      );
      schoolReqs.push({
        id: r.id,
        preferredSchoolOrgIds: r.preferred_school_org_ids_json ? JSON.parse(r.preferred_school_org_ids_json) : [],
        notes: r.notes || '',
        createdAt: r.created_at,
        blocks: (blockRows || []).map((b) => ({
          dayOfWeek: b.day_of_week,
          blockType: b.block_type,
          startTime: String(b.start_time || '').slice(0, 5),
          endTime: String(b.end_time || '').slice(0, 5)
        }))
      });
    }

    const cycleStart = startOfWeekMonday(new Date());
    const cycleEnd = addDays(cycleStart, 13);
    const week1Start = toYmd(cycleStart);
    const week2Start = toYmd(addDays(cycleStart, 7));

    // Skill Builder weekly availability (recurring blocks + weekly confirmation)
    const skillBuilderEligible = await getSkillBuilderEligibility(providerId);
    const sbSettings = await getAgencySkillBuilderSettings(agencyId);
    let skillBuilder = {
      eligible: skillBuilderEligible,
      requiredHoursPerWeek: sbSettings.requiredHoursPerWeek,
      totalHoursPerWeek: 0,
      confirmations: [], // [{ weekStartDate, confirmedAt }]
      needsConfirmation: false, // true when any of the next-two-weeks confirmations are missing
      blocks: []
    };
    if (skillBuilderEligible) {
      /** Map weekday -> school name(s) from slot assignments (for Skill Builder "departing from" auto-fill). */
      let schoolDayMap = {};
      try {
        const [schoolRows] = await pool.execute(
          `SELECT psa.day_of_week,
                  GROUP_CONCAT(DISTINCT s.name ORDER BY s.name SEPARATOR ' / ') AS names
           FROM provider_school_assignments psa
           INNER JOIN agencies s ON s.id = psa.school_organization_id
           INNER JOIN organization_affiliations oa
             ON oa.organization_id = psa.school_organization_id
            AND oa.agency_id = ?
            AND (oa.is_active = TRUE OR oa.is_active IS NULL)
           WHERE psa.provider_user_id = ?
             AND (psa.is_active = TRUE OR psa.is_active IS NULL)
           GROUP BY psa.day_of_week`,
          [agencyId, providerId]
        );
        for (const r of schoolRows || []) {
          const d = String(r.day_of_week || '').trim();
          const n = String(r.names || '').trim();
          if (d) schoolDayMap[d] = n;
        }
      } catch {
        schoolDayMap = {};
      }

      try {
        const [blockRows] = await pool.execute(
          `SELECT day_of_week, block_type, start_time, end_time, depart_from, depart_time, is_booked
           FROM provider_skill_builder_availability
           WHERE agency_id = ? AND provider_id = ?
           ORDER BY FIELD(day_of_week,'Monday','Tuesday','Wednesday','Thursday','Friday','Saturday','Sunday'), start_time ASC`,
          [agencyId, providerId]
        );
        const blocks = (blockRows || []).map((b) => ({
          dayOfWeek: b.day_of_week,
          blockType: b.block_type,
          startTime: String(b.start_time || '').slice(0, 5),
          endTime: String(b.end_time || '').slice(0, 5),
          departFrom: String(b.depart_from || '').trim(),
          departTime: b.depart_time ? String(b.depart_time).slice(0, 5) : '',
          isBooked: b.is_booked === true || b.is_booked === 1 || b.is_booked === '1'
        }));
        // Compute hours/week from saved blocks + Skill Builders program sessions (rostered events)
        let blockMinutes = 0;
        for (const b of blockRows || []) {
          const t = String(b.block_type || '').toUpperCase();
          if (t === 'AFTER_SCHOOL') blockMinutes += 90;
          else if (t === 'WEEKEND') blockMinutes += 180;
          else blockMinutes += minutesBetween(String(b.start_time || ''), String(b.end_time || ''));
        }
        const { totalMinutes: programMinutes, items: programCreditItems } =
          await computeSkillBuilderProgramCreditMinutesPerWeek(pool, { agencyId, providerId });
        const effectiveMinutes = blockMinutes + programMinutes;
        const [confRows] = await pool.execute(
          `SELECT week_start_date, confirmed_at
           FROM provider_skill_builder_availability_confirmations
           WHERE agency_id = ? AND provider_id = ? AND week_start_date IN (?, ?)
           ORDER BY week_start_date ASC`,
          [agencyId, providerId, week1Start, week2Start]
        );
        const byWeek = new Map();
        for (const r of confRows || []) {
          const wk = sqlDateValueToYmd(r.week_start_date);
          byWeek.set(wk, r.confirmed_at || null);
        }
        const confirmations = [
          { weekStartDate: week1Start, confirmedAt: byWeek.get(week1Start) || null },
          { weekStartDate: week2Start, confirmedAt: byWeek.get(week2Start) || null }
        ];
        skillBuilder = {
          eligible: true,
          requiredHoursPerWeek: sbSettings.requiredHoursPerWeek,
          blockHoursPerWeek: Math.round((blockMinutes / 60) * 100) / 100,
          programCreditHoursPerWeek: Math.round((programMinutes / 60) * 100) / 100,
          programCreditMinutesPerWeek: programMinutes,
          totalHoursPerWeek: Math.round((effectiveMinutes / 60) * 100) / 100,
          programCreditItems,
          confirmations,
          needsConfirmation: sbSettings.forceConfirmEnabled && confirmations.some((c) => !c.confirmedAt),
          blocks,
          schoolDayMap
        };
      } catch (e) {
        if (e?.code === 'ER_NO_SUCH_TABLE' || e?.code === 'ER_BAD_FIELD_ERROR') {
          // tables not migrated yet
        } else {
          throw e;
        }
      }
      if (skillBuilder.eligible) {
        skillBuilder.schoolDayMap = schoolDayMap;
      }
    }

    res.json({
      ok: true,
      agencyId,
      officeRequests: officeReqs,
      schoolRequests: schoolReqs,
      skillBuilder,
      cycle: {
        // For biweekly confirmation UX (current + next week)
        cycleStartDate: week1Start,
        cycleEndDate: toYmd(cycleEnd),
        weekStartDates: [week1Start, week2Start]
      }
    });
  } catch (e) {
    next(e);
  }
};

export const getMyVirtualWorkingHours = async (req, res, next) => {
  try {
    const agencyId = await resolveAgencyId(req);
    if (!(await requireAgencyMembership(req, res, agencyId))) return;
    const providerId = await requireProviderAvailabilityAccess({ actor: req.user, agencyId, providerId: req.params?.providerId || req.user?.id });
    if (!providerId) return res.status(400).json({ error: { message: 'Invalid user' } });

    const rows = await ProviderVirtualWorkingHours.listForProvider({ agencyId, providerId });
    const timeZone = await ProviderAvailabilityService.resolveAgencyTimeZone({ agencyId });
    res.json({ ok: true, agencyId, providerId, rows, timeZone });
  } catch (e) {
    next(e);
  }
};

export const putMyVirtualWorkingHours = async (req, res, next) => {
  try {
    const agencyId = await resolveAgencyId(req);
    if (!(await requireAgencyMembership(req, res, agencyId))) return;
    const providerId = await requireProviderAvailabilityAccess({ actor: req.user, agencyId, providerId: req.params?.providerId || req.user?.id });
    if (!providerId) return res.status(400).json({ error: { message: 'Invalid user' } });

    const rows = Array.isArray(req.body?.rows)
      ? req.body.rows
      : req.body?.virtualWorkingHours;
    if (!Array.isArray(rows)) return res.status(400).json({ error: { message: 'rows must be an array' } });
    if (rows.length > 100) return res.status(400).json({ error: { message: 'Too many rows' } });

    // An unchanged legacy opening can be retained while publishing a different
    // service. New and edited windows still require an active offering.
    const existing = await ProviderVirtualWorkingHours.listForProvider({ agencyId, providerId });
    const existingById = new Map(existing.map(row => [Number(row.id), row]));
    const equivalent = row => JSON.stringify(ProviderVirtualWorkingHours.normalizeRows([row]));
    const preservedIds = new Set();
    const unchanged = rows.filter(row => {
      const id = Number(row.id);
      const old = existingById.get(id);
      if (!old || preservedIds.has(id) || equivalent(row) !== equivalent(old)) return false;
      preservedIds.add(id);
      return true;
    });
    const changed = rows.filter(row => !unchanged.includes(row));
    const normalized = ProviderVirtualWorkingHours.normalizeRows([...unchanged, ...await prepareAvailabilityServices(providerId, agencyId, changed)]);
    if (normalized.length !== rows.length) return res.status(400).json({error:{message:'Each window needs a valid day and time range. Choose a matching first date for one-time or alternating-week availability.'}});

    const saved = await ProviderVirtualWorkingHours.replaceForProvider({ agencyId, providerId, rows: normalized });
    res.json({ ok: true, agencyId, providerId, rows: saved });
  } catch (e) {
    next(e);
  }
};

/** PATCH /api/availability/me/virtual-working-hours/:id — move/resize a single open-slot window */
export const patchMyVirtualWorkingHoursRow = async (req, res, next) => {
  try {
    const agencyId = await resolveAgencyId(req);
    if (!(await requireAgencyMembership(req, res, agencyId))) return;
    const providerId = await requireProviderAvailabilityAccess({ actor: req.user, agencyId, providerId: req.params?.providerId || req.user?.id });
    if (!providerId) return res.status(400).json({ error: { message: 'Invalid user' } });
    const id = Number(req.params?.id || 0);
    if (!id) return res.status(400).json({ error: { message: 'Invalid id' } });

    if(req.body?.scope){const {editAvailabilityPublication}=await import('../services/availabilityPublicationEdit.service.js');return res.json(await editAvailabilityPublication({...req.body,agencyId,providerId,kind:'weekly',id,action:'move'}));}
    const dayOfWeek = req.body?.dayOfWeek || req.body?.day_of_week;
    const startTime = req.body?.startTime || req.body?.start_time;
    const endTime = req.body?.endTime || req.body?.end_time;
    if(req.body?.serviceType!==undefined)await prepareAvailabilityServices(providerId,agencyId,[{id:req.params.id,serviceType:req.body.serviceType}]);
    const updated = await ProviderVirtualWorkingHours.updateRowForProvider({
      id,
      agencyId,
      providerId,
      dayOfWeek,
      startTime,
      endTime,
      availableForIntake: req.body?.availableForIntake,
      availableForSession: req.body?.availableForSession,
      frequency: req.body?.frequency, startDate:req.body?.startDate, endDate:req.body?.endDate, purpose:req.body?.purpose, serviceType:req.body?.serviceType
    });
    res.json({ ok: true, agencyId, providerId, row: updated });
  } catch (e) {
    if (e?.status === 404) return res.status(404).json({ error: { message: e.message } });
    if (String(e?.message || '').includes('Invalid')) {
      return res.status(400).json({ error: { message: e.message } });
    }
    next(e);
  }
};

export const getProviderWeekAvailability = async (req, res, next) => {
  try {
    const agencyId = await resolveAgencyId(req);
    if (!(await requireAgencyMembership(req, res, agencyId))) return;

    const providerId = parseIntSafe(req.params.providerId);
    if (!providerId) return res.status(400).json({ error: { message: 'Invalid providerId' } });

    const role = String(req.user?.role || '').toLowerCase();
    const intakeLab = String(req.query.intakeLab || 'false').toLowerCase() === 'true';
    const requestUserId = Number(req.user?.id || 0);
    const isSelf = requestUserId === Number(providerId);
    let canViewProvider = isSelf || canManageAvailability(role);
    if (!canViewProvider && role === 'supervisor' && intakeLab) {
      canViewProvider = true;
    } else if (!canViewProvider && role === 'supervisor') {
      canViewProvider = await isSupervisorOfProvider({ supervisorId: requestUserId, providerId, agencyId });
    }
    if (!canViewProvider) {
      return res.status(403).json({ error: { message: 'Access denied' } });
    }

    const weekStartYmd = String(req.query.weekStart || new Date().toISOString().slice(0, 10)).slice(0, 10);
    const includeGoogleBusy = String(req.query.includeGoogleBusy || 'true').toLowerCase() === 'true';
    const slotMinutes = parseIntSafe(req.query.slotMinutes) || 60;
    const intakeOnly =
      String(req.query.sessionType || '').trim().toUpperCase() === 'INTAKE' ||
      String(req.query.intakeOnly || '').trim().toLowerCase() === 'true';
    const externalCalendarIds = String(req.query.externalCalendarIds || '')
      .split(',')
      .map((x) => parseIntSafe(x))
      .filter((n) => Number.isInteger(n) && n > 0);

    const r = await ProviderAvailabilityService.computeWeekAvailability({
      agencyId,
      providerId,
      weekStartYmd,
      includeGoogleBusy,
      externalCalendarIds,
      slotMinutes,
      intakeOnly
    });

    res.json({
      ok: true,
      agencyId: r.agencyId,
      providerId: r.providerId,
      weekStart: r.weekStart,
      weekEnd: r.weekEnd,
      timeZone: r.timeZone,
      slotMinutes: r.slotMinutes,
      virtualSlots: r.virtualSlots || [],
      inPersonSlots: r.inPersonSlots || [],
      calendarWarnings: r.calendarWarnings || []
    });
  } catch (e) {
    next(e);
  }
};

export const createMyOfficeAvailabilityRequest = async (req, res, next) => {
  let conn = null;
  try {
    const agencyId = await resolveAgencyId(req);
    if (!(await requireAgencyMembership(req, res, agencyId))) return;
    const providerId = await requireProviderAvailabilityAccess({ actor: req.user, agencyId, providerId: req.body?.providerId || req.user.id });

    const preferredOfficeIds = Array.isArray(req.body?.preferredOfficeIds)
      ? req.body.preferredOfficeIds
      : Array.isArray(req.body?.officeLocationIds)
        ? req.body.officeLocationIds
        : [];
    const officeIds = preferredOfficeIds.map((n) => parseIntSafe(n)).filter((n) => Number.isInteger(n) && n > 0);
    const notes = String(req.body?.notes || '').trim().slice(0, 2000);
    const slots = Array.isArray(req.body?.slots) ? req.body.slots : [];
    const recurrenceRaw = req.body?.requestedFrequency ?? req.body?.recurrence ?? 'ONCE';
    const occurrenceCountRaw = req.body?.requestedOccurrenceCount ?? req.body?.bookedOccurrenceCount ?? req.body?.occurrenceCount ?? null;
    const requestedStartDate = normalizeYmd(req.body?.requestedStartDate) || toYmd(new Date());
    const weeklyRequestedOccurrences = parseIntSafe(occurrenceCountRaw);
    if (String(recurrenceRaw || '').trim().toUpperCase() === 'WEEKLY'
      && Number.isInteger(weeklyRequestedOccurrences)
      && weeklyRequestedOccurrences > 6) {
      return res.status(400).json({ error: { message: 'Weekly office requests are limited to 6 occurrences.' } });
    }
    const requestedRecurrence = normalizeOfficeRequestRecurrence({
      recurrenceRaw,
      occurrenceCountRaw
    });

    // Validate office IDs are accessible to this agency (multi-agency office support)
    if (officeIds.length > 0) {
      const allowedOfficeIds = await OfficeLocationAgency.listOfficeIdsForAgencies([agencyId]);
      const allowedSet = new Set((allowedOfficeIds || []).map((x) => Number(x)));
      const bad = officeIds.filter((id) => !allowedSet.has(Number(id)));
      if (bad.length) return res.status(400).json({ error: { message: 'One or more selected offices are not available for this agency.' } });
    }

    let normalizedSlots = [];
    for (const s of slots) {
      const weekday = parseIntSafe(s?.weekday);
      const startHour = parseIntSafe(s?.startHour);
      const endHour = parseIntSafe(s?.endHour);
      const roomId = parseIntSafe(s?.roomId);
      if (!(weekday >= 0 && weekday <= 6)) continue;
      if (!(startHour >= 0 && startHour <= 23)) continue;
      if (!(endHour >= 1 && endHour <= 24)) continue;
      if (!(endHour > startHour)) continue;
      normalizedSlots.push({ weekday, startHour, endHour, roomId: Number.isInteger(roomId) && roomId > 0 ? roomId : null });
    }
    if (normalizedSlots.length === 0) {
      return res.status(400).json({ error: { message: 'At least one day/time slot is required.' } });
    }

    const preferences = await resolveOfficeRequestPreferences(pool, {agencyId,officeIds,slots:normalizedSlots,preferredRoomIds:req.body?.preferredRoomIds,preferredRoomId:req.body?.preferredRoomId});
    normalizedSlots = preferences.slots;
    const specificRoom = req.body?.requirePreferredRoom === true;
    if (specificRoom && (officeIds.length !== 1 || preferences.preferredRooms.length !== 1)) {
      return res.status(400).json({ error: { message: 'Choose a single building and room for this request.' } });
    }

    const requestWindows = distinctOfficeRequestWindows(normalizedSlots, requestedStartDate);
    if (requestedRecurrence.recurrence === 'ONCE') {
      const timeZone = await ProviderAvailabilityService.resolveAgencyTimeZone({agencyId});
      for (const window of requestWindows) assertOfficeRequestNotExpired({startDate:window.startDate,recurrence:'ONCE',endHour:window.endHour,timeZone});
    }

    // When replacing a prior request (date/time/frequency changed), cancel that pending
    // request so soft-holds clear and the new series can be submitted.
    const replaceRequestId = parseIntSafe(req.body?.replaceRequestId ?? req.body?.supersedeRequestId);
    const supersedePrevious = req.body?.supersedePrevious === true || req.body?.supersede_previous === true
      || !!replaceRequestId;
    let supersedeId = replaceRequestId || null;
    if (supersedePrevious && !supersedeId) {
      const [rows] = await pool.execute(
        `SELECT id FROM provider_office_availability_requests
         WHERE agency_id = ? AND provider_id = ? AND status = 'PENDING'
         ORDER BY created_at DESC, id DESC
         LIMIT 1`,
        [agencyId, providerId]
      );
      supersedeId = Number(rows?.[0]?.id || 0) || null;
    }

    conn = await pool.getConnection();
    await lockOfficeRequests(conn);
    await conn.beginTransaction();

    const cancelledIds = [];
    if (supersedeId) {
      const [prevRows] = await conn.execute(
        `SELECT id FROM provider_office_availability_requests
         WHERE id = ? AND agency_id = ? AND provider_id = ? AND status = 'PENDING'
         LIMIT 1`,
        [supersedeId, agencyId, providerId]
      );
      for (const row of prevRows || []) {
        const prevId = Number(row?.id || 0);
        if (!prevId) continue;
        await conn.execute(
          `UPDATE provider_office_availability_requests
           SET status = 'CANCELLED',
               resolved_at = NOW(),
               resolved_by_user_id = ?,
               updated_at = CURRENT_TIMESTAMP
           WHERE id = ? AND status = 'PENDING'`,
          [providerId, prevId]
        );
        cancelledIds.push(prevId);
        try {
          await Notification.markAllAsResolvedForFilter(agencyId, {
            relatedEntityType: 'provider_office_availability_request',
            relatedEntityId: prevId
          });
        } catch { /* non-blocking */ }
      }
    }

    const allowedOffices = officeIds.length ? officeIds : await OfficeLocationAgency.listOfficeIdsForAgencies([agencyId]);
    if (!allowedOffices.length) throw Object.assign(new Error('Choose an accessible building.'), {status:400});
    const requestIds = [];
    for (const window of requestWindows) {
      let allocation, lastError;
      for (const officeId of allowedOffices) {
        try { allocation = await allocateOfficeRoom(conn, { ...window, source: 'intake', officeId:Number(officeId), providerId, roomType:req.body?.roomType || 'counseling', roomId:specificRoom ? window.roomId : null, preferredRoomIds:preferences.preferredRooms.map(r=>Number(r.id)), recurrence:requestedRecurrence.recurrence, occurrenceCount:requestedRecurrence.occurrenceCount }); break; }
        catch(error) { if(error.code==='ALREADY_REQUESTED')throw error; if(error.code!=='NO_SUITABLE_OFFICE')throw error; lastError=error; }
      }
      if(!allocation)throw lastError || new Error('No suitable office available.');
      window.roomId=allocation.roomId;
      requestIds.push(...await insertOfficeRequestWindows(conn, {
        agencyId, providerId,
        officesJson: officeIds.length ? JSON.stringify(officeIds) : null,
        roomsJson: preferences.preferredRooms.length ? JSON.stringify(preferences.preferredRooms) : null,
        notes, recurrence: requestedRecurrence.recurrence, occurrenceCount: requestedRecurrence.occurrenceCount
      }, [window]));
    }
    const requestId = requestIds[0];

    await conn.commit();
    await unlockOfficeRequests(conn);
    conn.release();
    conn = null;

    try {
      const {notifyOfficeRequestPending}=await import('../services/officeApprovalWorkflow.service.js');
      for(const id of requestIds) await notifyOfficeRequestPending({source:'intake',id,providerId,agencyId});
    } catch(error) { console.error('[office-request] Pending alert failed',error.message); }

    res.status(201).json({
      ok: true,
      id: requestId,
      request: { id: requestId },
      requestIds,
      supersededRequestIds: cancelledIds
    });
  } catch (e) {
    if (conn) {
      try { await conn.rollback(); } catch { /* ignore */ }
    }
    next(e);
  } finally {
    if (conn) { await unlockOfficeRequests(conn).catch(()=>{}); conn.release(); }
  }
};

export const createMySchoolAvailabilityRequest = async (req, res, next) => {
  let conn = null;
  try {
    const agencyId = await resolveAgencyId(req);
    if (!(await requireAgencyMembership(req, res, agencyId))) return;
    const providerId = req.user.id;

    // Preferred schools optional (Caseload Hub open-day apply); empty = staff assigns school.
    const rawPreferred = Array.isArray(req.body?.preferredSchoolOrgIds)
      ? req.body.preferredSchoolOrgIds
      : Array.isArray(req.body?.schoolOrgIds)
        ? req.body.schoolOrgIds
        : [];
    const schoolOrgIds = [
      ...new Set(
        rawPreferred
          .map((x) => parseIntSafe(x))
          .filter((n) => Number.isInteger(n) && n > 0)
      )
    ].slice(0, 20);
    const notes = String(req.body?.notes || '').trim().slice(0, 2000);
    const requestKind = normalizeSchoolRequestKind(req.body?.requestKind);
    const blocks = Array.isArray(req.body?.blocks) ? req.body.blocks : [];

    const normalizedBlocks = [];
    for (const b of blocks) {
      const dayOfWeek = normalizeDayName(b?.dayOfWeek);
      if (!dayOfWeek) continue;
      if (!WEEKDAY_SET.has(dayOfWeek)) continue; // school daytime is weekday-only
      const startTime = normalizeTimeHHMM(b?.startTime);
      const endTime = normalizeTimeHHMM(b?.endTime);
      if (!startTime || !endTime) continue;
      if (endTime <= startTime) continue;
      // Soft guard to keep this "daytime" (allow 06:00–18:00)
      if (startTime < '06:00:00') continue;
      if (endTime > '18:00:00') continue;
      const blockSchoolOrgId = parseIntSafe(b?.schoolOrganizationId);
      if (blockSchoolOrgId && !schoolOrgIds.includes(blockSchoolOrgId)) {
        schoolOrgIds.push(blockSchoolOrgId);
      }
      normalizedBlocks.push({ dayOfWeek, blockType: 'CUSTOM', startTime, endTime });
    }
    if (normalizedBlocks.length === 0) {
      return res.status(400).json({ error: { message: 'At least one weekday daytime block is required (06:00–18:00).' } });
    }

    if (requestKind === 'schedule_adjustment') {
      const parsedNotes = parseSchoolRequestNotes(notes);
      if (!scheduleAdjustmentHasChanges(parsedNotes)) {
        return res.status(400).json({
          error: {
            message:
              'No schedule changes were detected. Update hours or slot count before submitting, or use Confirm current availability if nothing needs to change.'
          }
        });
      }
    }

    conn = await pool.getConnection();
    await conn.beginTransaction();

    // Replace any existing pending request of the same kind for this provider/agency so users can
    // resubmit/update without a dead-end after an earlier request. Schedule adjustments may stack
    // (multiple days/schools) — only additional-hours requests replace each other.
    if (requestKind === 'additional_hours') {
      const [existing] = await conn.execute(
        `SELECT id FROM provider_school_availability_requests
         WHERE agency_id = ? AND provider_id = ? AND status = 'PENDING' AND request_kind = 'additional_hours'`,
        [agencyId, providerId]
      );
      for (const row of existing || []) {
        const prevId = Number(row?.id || 0);
        if (!prevId) continue;
        await conn.execute(
          `UPDATE provider_school_availability_requests
           SET status = 'CANCELLED',
               resolved_at = NOW(),
               resolved_by_user_id = ?,
               updated_at = CURRENT_TIMESTAMP
           WHERE id = ? AND status = 'PENDING'`,
          [providerId, prevId]
        );
        try {
          await Notification.markAllAsResolvedForFilter(agencyId, {
            relatedEntityType: 'provider_school_availability_request',
            relatedEntityId: prevId
          });
        } catch { /* non-blocking */ }
      }
    }

    if (requestKind === 'schedule_adjustment') {
      const replaceRequestId = parseIntSafe(req.body?.replaceRequestId);
      const targetDay = normalizedBlocks[0]?.dayOfWeek || null;
      const targetSchoolOrgId = schoolOrgIds[0] || null;
      const [existingAdjustments] = await conn.execute(
        `SELECT r.id, r.preferred_school_org_ids_json, r.notes
         FROM provider_school_availability_requests r
         INNER JOIN provider_school_availability_request_blocks b ON b.request_id = r.id
         WHERE r.agency_id = ? AND r.provider_id = ? AND r.status = 'PENDING'
           AND r.request_kind = 'schedule_adjustment'
           AND b.day_of_week = ?`,
        [agencyId, providerId, targetDay]
      );
      for (const row of existingAdjustments || []) {
        const prevId = Number(row?.id || 0);
        if (!prevId) continue;
        if (replaceRequestId && prevId === replaceRequestId) {
          await conn.execute(
            `UPDATE provider_school_availability_requests
             SET status = 'CANCELLED',
                 resolved_at = NOW(),
                 resolved_by_user_id = ?,
                 updated_at = CURRENT_TIMESTAMP
             WHERE id = ? AND status = 'PENDING'`,
            [providerId, prevId]
          );
          try {
            await Notification.markAllAsResolvedForFilter(agencyId, {
              relatedEntityType: 'provider_school_availability_request',
              relatedEntityId: prevId
            });
          } catch { /* non-blocking */ }
          continue;
        }
        if (!targetSchoolOrgId) continue;
        let rowSchoolId = null;
        try {
          const ids = row.preferred_school_org_ids_json ? JSON.parse(row.preferred_school_org_ids_json) : [];
          rowSchoolId = Number(ids[0]) || null;
        } catch {
          rowSchoolId = null;
        }
        if (!rowSchoolId) {
          const m = String(row.notes || '').match(/Schedule adjustment request for (.+?) \|/);
          const schoolName = m?.[1]?.trim();
          if (schoolName) {
            const [schRows] = await pool.execute(
              `SELECT id FROM agencies WHERE name = ? LIMIT 1`,
              [schoolName]
            );
            rowSchoolId = schRows?.[0]?.id ? Number(schRows[0].id) : null;
          }
        }
        if (rowSchoolId !== targetSchoolOrgId) continue;
        await conn.execute(
          `UPDATE provider_school_availability_requests
           SET status = 'CANCELLED',
               resolved_at = NOW(),
               resolved_by_user_id = ?,
               updated_at = CURRENT_TIMESTAMP
           WHERE id = ? AND status = 'PENDING'`,
          [providerId, prevId]
        );
        try {
          await Notification.markAllAsResolvedForFilter(agencyId, {
            relatedEntityType: 'provider_school_availability_request',
            relatedEntityId: prevId
          });
        } catch { /* non-blocking */ }
      }
    }

    const preferredJson = schoolOrgIds.length ? JSON.stringify(schoolOrgIds) : null;
    const [result] = await conn.execute(
      `INSERT INTO provider_school_availability_requests
        (agency_id, provider_id, preferred_school_org_ids_json, notes, request_kind, status)
       VALUES (?, ?, ?, ?, ?, 'PENDING')`,
      [agencyId, providerId, preferredJson, notes || null, requestKind]
    );
    const requestId = result.insertId;

    for (const b of normalizedBlocks) {
      await conn.execute(
        `INSERT INTO provider_school_availability_request_blocks
          (request_id, day_of_week, block_type, start_time, end_time)
         VALUES (?, ?, ?, ?, ?)`,
        [requestId, b.dayOfWeek, b.blockType, b.startTime, b.endTime]
      );
    }

    await conn.commit();

    try {
      const [userRows] = await pool.execute(
        `SELECT first_name, last_name
         FROM users
         WHERE id = ?
         LIMIT 1`,
        [providerId]
      );
      const providerName = userRows?.[0]
        ? `${userRows[0].first_name || ''} ${userRows[0].last_name || ''}`.trim() || `Provider #${providerId}`
        : `Provider #${providerId}`;
      await Notification.create({
        type: 'school_availability_request_pending',
        severity: 'info',
        title: requestKind === 'schedule_adjustment' ? 'Schedule adjustment pending' : 'School request pending',
        message:
          requestKind === 'schedule_adjustment'
            ? `${providerName} requested a schedule adjustment. Review in Availability Intake (Schedule adjustments).`
            : `${providerName} requested school availability. Review in Availability Intake (School Requests).`,
        audienceJson: { admin: true, clinicalPracticeAssistant: true, schoolStaff: false },
        userId: null,
        agencyId,
        relatedEntityType: 'provider_school_availability_request',
        relatedEntityId: requestId,
        actorUserId: providerId
      });
    } catch {
      /* non-blocking */
    }

    res.status(201).json({ ok: true, id: requestId });
  } catch (e) {
    if (conn) {
      try { await conn.rollback(); } catch { /* ignore */ }
    }
    next(e);
  } finally {
    if (conn) conn.release();
  }
};

export const confirmMySupervisedAvailability = async (req, res, next) => {
  let conn = null;
  try {
    const agencyId = await resolveAgencyId(req);
    if (!(await requireAgencyMembership(req, res, agencyId))) return;
    const providerId = req.user.id;

    const supervised = await isUserSupervised({ providerId, agencyId });
    if (!supervised) return res.status(403).json({ error: { message: 'Supervised availability confirmation is not required for your account.' } });

    const cycleStart = startOfWeekMonday(new Date());
    const week1Start = toYmd(cycleStart);
    const week2Start = toYmd(addDays(cycleStart, 7));
    const cycleEnd = toYmd(addDays(cycleStart, 13));

    const blocks = Array.isArray(req.body?.blocks) ? req.body.blocks : [];
    const normalized = [];
    for (const b of blocks) {
      const weekStartDate = String(b?.weekStartDate || '').slice(0, 10);
      if (![week1Start, week2Start].includes(weekStartDate)) continue;
      const dayOfWeek = normalizeDayName(b?.dayOfWeek);
      const blockType = normalizeBlockType(b?.blockType);
      if (!dayOfWeek || !blockType) continue;
      if (blockType === 'AFTER_SCHOOL') {
        if (!WEEKDAY_SET.has(dayOfWeek)) continue;
        normalized.push({ weekStartDate, dayOfWeek, blockType: 'AFTER_SCHOOL', startTime: '14:30:00', endTime: '17:00:00' });
      } else if (blockType === 'WEEKEND') {
        if (!WEEKEND_SET.has(dayOfWeek)) continue;
        normalized.push({ weekStartDate, dayOfWeek, blockType: 'WEEKEND', startTime: '11:30:00', endTime: '15:30:00' });
      }
    }

    // Validate per-week minimum rule
    const byWeek = new Map();
    for (const b of normalized) {
      if (!byWeek.has(b.weekStartDate)) byWeek.set(b.weekStartDate, []);
      byWeek.get(b.weekStartDate).push(b);
    }
    for (const wk of [week1Start, week2Start]) {
      const arr = byWeek.get(wk) || [];
      const count = arr.length;
      const hasWeekend = arr.some((x) => WEEKEND_SET.has(x.dayOfWeek));
      const ok = count >= 4 || (count >= 3 && hasWeekend);
      if (!ok) {
        return res.status(400).json({
          error: { message: `Week starting ${wk} must have either 3 blocks including a weekend day, or 4 blocks.` }
        });
      }
    }

    conn = await pool.getConnection();
    await conn.beginTransaction();

    // Upsert confirmation
    const [existing] = await conn.execute(
      `SELECT id
       FROM supervised_availability_confirmations
       WHERE agency_id = ? AND provider_id = ? AND cycle_start_date = ?
       LIMIT 1`,
      [agencyId, providerId, week1Start]
    );
    let confirmationId = existing?.[0]?.id || null;
    if (!confirmationId) {
      const [ins] = await conn.execute(
        `INSERT INTO supervised_availability_confirmations
          (agency_id, provider_id, cycle_start_date, cycle_end_date, confirmed_at)
         VALUES (?, ?, ?, ?, NOW())`,
        [agencyId, providerId, week1Start, cycleEnd]
      );
      confirmationId = ins.insertId;
    } else {
      await conn.execute(
        `UPDATE supervised_availability_confirmations
         SET cycle_end_date = ?, confirmed_at = NOW()
         WHERE id = ?`,
        [cycleEnd, confirmationId]
      );
      await conn.execute(`DELETE FROM supervised_availability_blocks WHERE confirmation_id = ?`, [confirmationId]);
    }

    for (const b of normalized) {
      await conn.execute(
        `INSERT INTO supervised_availability_blocks
          (confirmation_id, week_start_date, day_of_week, block_type, start_time, end_time)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [confirmationId, b.weekStartDate, b.dayOfWeek, b.blockType, b.startTime, b.endTime]
      );
    }

    await conn.commit();
    res.json({ ok: true, confirmationId, cycleStartDate: week1Start, cycleEndDate: cycleEnd });
  } catch (e) {
    if (conn) {
      try { await conn.rollback(); } catch { /* ignore */ }
    }
    next(e);
  } finally {
    if (conn) conn.release();
  }
};

export const submitMySkillBuilderAvailability = async (req, res, next) => {
  let conn = null;
  try {
    const agencyId = await resolveAgencyId(req);
    if (!(await requireAgencyMembership(req, res, agencyId))) return;
    const providerId = req.user.id;

    const eligible = await getSkillBuilderEligibility(providerId);
    if (!eligible) {
      return res.status(403).json({ error: { message: 'Skill Builder availability is not enabled for your account.' } });
    }

    const sbSettings = await getAgencySkillBuilderSettings(agencyId);
    const requiredMinutes = sbSettings.requiredHoursPerWeek * 60;
    const reqHrsLabel = sbSettings.requiredHoursPerWeek;

    const blocks = Array.isArray(req.body?.blocks) ? req.body.blocks : [];
    const normalizedBlocks = normalizeSkillBuilderBlocks(blocks);
    const { totalMinutes: programMinutes } = await computeSkillBuilderProgramCreditMinutesPerWeek(pool, {
      agencyId,
      providerId
    });
    if (normalizedBlocks.length === 0 && programMinutes < requiredMinutes) {
      return res.status(400).json({
        error: {
          message:
            `Add at least one availability block, or your Skill Builders program bookings must already total at least ${reqHrsLabel} hours per week.`
        }
      });
    }

    const totalMinutes = totalMinutesForSkillBuilderBlocks(normalizedBlocks);
    if (totalMinutes + programMinutes < requiredMinutes) {
      return res.status(400).json({
        error: {
          message:
            `Your availability blocks plus time booked on Skill Builders programs must total at least ${reqHrsLabel} hours per week.`
        }
      });
    }

    const cycleStart = startOfWeekMonday(new Date());
    const weekStart = toYmd(cycleStart);
    const nextWeekStart = toYmd(addDays(cycleStart, 7));

    conn = await pool.getConnection();
    await conn.beginTransaction();

    await replaceProviderSkillBuilderAvailabilityBlocks(conn, {
      agencyId,
      providerId,
      normalizedBlocks
    });
    await upsertBiweeklySkillBuilderConfirmations(conn, { agencyId, providerId });

    await conn.commit();
    res.json({
      ok: true,
      weekStartDates: [weekStart, nextWeekStart],
      totalHoursPerWeek: Math.round(((totalMinutes + programMinutes) / 60) * 100) / 100,
      blockHoursPerWeek: Math.round((totalMinutes / 60) * 100) / 100,
      programCreditHoursPerWeek: Math.round((programMinutes / 60) * 100) / 100
    });
  } catch (e) {
    if (conn) {
      try { await conn.rollback(); } catch { /* ignore */ }
    }
    next(e);
  } finally {
    if (conn) conn.release();
  }
};

export const confirmMySkillBuilderAvailability = async (req, res, next) => {
  let conn = null;
  try {
    const agencyId = await resolveAgencyId(req);
    if (!(await requireAgencyMembership(req, res, agencyId))) return;
    const providerId = req.user.id;

    const eligible = await getSkillBuilderEligibility(providerId);
    if (!eligible) {
      return res.status(403).json({ error: { message: 'Skill Builder availability is not enabled for your account.' } });
    }

    const sbSettings = await getAgencySkillBuilderSettings(agencyId);
    const requiredMinutes = sbSettings.requiredHoursPerWeek * 60;
    const reqHrsLabel = sbSettings.requiredHoursPerWeek;

    const rawBlocks = Array.isArray(req.body?.blocks) ? req.body.blocks : [];
    const normalizedFromRequest =
      rawBlocks.length > 0 ? normalizeSkillBuilderBlocks(rawBlocks) : null;
    if (rawBlocks.length > 0 && (!normalizedFromRequest || normalizedFromRequest.length === 0)) {
      return res.status(400).json({
        error: {
          message:
            'No valid availability blocks could be read. Check weekday, block type, and “Departing from” on each row.'
        }
      });
    }

    const { totalMinutes: programMinutes } = await computeSkillBuilderProgramCreditMinutesPerWeek(pool, {
      agencyId,
      providerId
    });

    let blockMinutes = 0;

    if (normalizedFromRequest && normalizedFromRequest.length > 0) {
      blockMinutes = totalMinutesForSkillBuilderBlocks(normalizedFromRequest);
      if (blockMinutes + programMinutes < requiredMinutes) {
        return res.status(400).json({
          error: {
            message:
              `Your availability blocks plus time booked on Skill Builders programs must total at least ${reqHrsLabel} hours per week.`
          }
        });
      }
    } else {
      // No blocks in request: require already-saved rows meeting the minimum (legacy one-step confirm).
      let rows = [];
      try {
        const [blockRows] = await pool.execute(
          `SELECT block_type, start_time, end_time
           FROM provider_skill_builder_availability
           WHERE agency_id = ? AND provider_id = ?`,
          [agencyId, providerId]
        );
        rows = blockRows || [];
      } catch (e) {
        if (e?.code === 'ER_NO_SUCH_TABLE' || e?.code === 'ER_BAD_FIELD_ERROR') {
          return res.status(400).json({ error: { message: 'Skill Builder availability tables are not available yet. Run migrations.' } });
        }
        throw e;
      }

      for (const b of rows) {
        const t = String(b.block_type || '').toUpperCase();
        if (t === 'AFTER_SCHOOL') blockMinutes += 90;
        else if (t === 'WEEKEND') blockMinutes += 180;
        else blockMinutes += minutesBetween(String(b.start_time || ''), String(b.end_time || ''));
      }

      if (blockMinutes + programMinutes < requiredMinutes) {
        return res.status(400).json({
          error: {
            message:
              `Your saved availability plus Skill Builders program time is under ${reqHrsLabel} hours/week. Save your blocks first, or use Confirm with your current form data.`
          }
        });
      }
    }

    const cycleStart = startOfWeekMonday(new Date());
    const weekStart = toYmd(cycleStart);
    const nextWeekStart = toYmd(addDays(cycleStart, 7));
    const requested = Array.isArray(req.body?.weekStartDates) ? req.body.weekStartDates : null;
    const allowed = new Set([weekStart, nextWeekStart]);
    const weekStartDates = requested
      ? [...new Set(requested.map((x) => String(x || '').slice(0, 10)).filter((x) => allowed.has(x)))]
      : [weekStart, nextWeekStart];
    if (weekStartDates.length === 0) {
      return res.status(400).json({ error: { message: 'weekStartDates must include the current and/or next week start date' } });
    }

    conn = await pool.getConnection();
    await conn.beginTransaction();
    if (normalizedFromRequest && normalizedFromRequest.length > 0) {
      await replaceProviderSkillBuilderAvailabilityBlocks(conn, {
        agencyId,
        providerId,
        normalizedBlocks: normalizedFromRequest
      });
    }
    for (const wk of weekStartDates) {
      // eslint-disable-next-line no-await-in-loop
      await conn.execute(
        `INSERT INTO provider_skill_builder_availability_confirmations
          (agency_id, provider_id, week_start_date, confirmed_at)
         VALUES (?, ?, ?, NOW())
         ON DUPLICATE KEY UPDATE confirmed_at = VALUES(confirmed_at)`,
        [agencyId, providerId, wk]
      );
    }

    // Clear forced-confirm flag (confirm-only requirement).
    try {
      await conn.execute(
        `UPDATE users SET skill_builder_confirm_required_next_login = 0 WHERE id = ?`,
        [providerId]
      );
    } catch (e) {
      // Migration may not be applied yet; don't block confirmation.
      if (e?.code !== 'ER_BAD_FIELD_ERROR' && e?.code !== 'ER_NO_SUCH_TABLE') throw e;
    }
    await conn.commit();

    res.json({
      ok: true,
      weekStartDates,
      totalHoursPerWeek: Math.round(((blockMinutes + programMinutes) / 60) * 100) / 100
    });
  } catch (e) {
    if (conn) {
      try { await conn.rollback(); } catch { /* ignore */ }
    }
    next(e);
  } finally {
    if (conn) conn.release();
  }
};

export const listSkillBuildersAvailability = async (req, res, next) => {
  try {
    const agencyId = await resolveAgencyId(req);
    if (!(await requireAgencyMembership(req, res, agencyId))) return;
    const allowed = await canAccessSkillBuilderAdmin(req);
    if (!allowed) return res.status(403).json({ error: { message: 'Access denied' } });
    const organizationIdRaw = req.query.organizationId ?? req.body?.organizationId ?? null;
    const organizationId = parseIntSafe(organizationIdRaw);

    // Week start (Monday) for confirmation lookup; defaults to current week.
    const ws = String(req.query.weekStart || '').trim();
    const weekStart = ws && /^\d{4}-\d{2}-\d{2}$/.test(ws) ? ws : toYmd(startOfWeekMonday(new Date()));

    let organizationFilter = null;
    if (organizationId && organizationId !== agencyId) {
      const [orgRows] = await pool.execute(
        `SELECT id, name, organization_type
         FROM agencies
         WHERE id = ?
         LIMIT 1`,
        [organizationId]
      );
      const org = orgRows?.[0] || null;
      if (!org) {
        return res.status(400).json({ error: { message: 'Selected organization was not found' } });
      }
      const [affRows] = await pool.execute(
        `SELECT 1
         FROM organization_affiliations
         WHERE agency_id = ?
           AND organization_id = ?
           AND is_active = TRUE
         LIMIT 1`,
        [agencyId, organizationId]
      );
      if (!affRows?.[0]) {
        return res.status(400).json({ error: { message: 'Selected organization is not affiliated with this agency' } });
      }
      organizationFilter = {
        id: Number(org.id),
        name: String(org.name || '').trim() || `Organization ${org.id}`,
        organizationType: String(org.organization_type || 'school').toLowerCase()
      };
    }

    const sbSettings = await getAgencySkillBuilderSettings(agencyId);

    const providerSql = [
      `SELECT u.id, u.first_name, u.last_name, u.email,`,
      `       c.confirmed_at`,
      `FROM users u`,
      `JOIN user_agencies ua ON ua.user_id = u.id AND ua.agency_id = ?`,
      `LEFT JOIN provider_skill_builder_availability_confirmations c`,
      `  ON c.agency_id = ua.agency_id AND c.provider_id = u.id AND c.week_start_date = ?`,
      `WHERE u.skill_builder_eligible = TRUE`,
      `  AND (u.is_archived = FALSE OR u.is_archived IS NULL)`,
      `  AND (u.is_active = TRUE OR u.is_active IS NULL)`,
      `  AND (u.status IS NULL OR UPPER(u.status) <> 'ARCHIVED')`
    ];
    const providerParams = [agencyId, weekStart];
    if (organizationFilter?.id) {
      providerSql.push(
        `  AND EXISTS (`,
        `    SELECT 1 FROM user_agencies ua_org`,
        `    WHERE ua_org.user_id = u.id`,
        `      AND ua_org.agency_id = ?`,
        `  )`
      );
      providerParams.push(organizationFilter.id);
    }
    providerSql.push(`ORDER BY u.last_name ASC, u.first_name ASC, u.id ASC`);
    const [providerRows] = await pool.execute(providerSql.join('\n'), providerParams);
    const providers = (providerRows || []).map((r) => ({
      id: Number(r.id),
      firstName: r.first_name || '',
      lastName: r.last_name || '',
      email: r.email || '',
      confirmedAt: r.confirmed_at || null,
      blocks: []
    }));

    const ids = providers.map((p) => Number(p.id)).filter((n) => Number.isInteger(n) && n > 0);
    if (ids.length === 0) return res.json({ ok: true, agencyId, weekStart, providers: [] });

    const placeholders = ids.map(() => '?').join(',');
    const [blockRows] = await pool.execute(
      `SELECT provider_id, day_of_week, block_type, start_time, end_time, depart_from, depart_time, is_booked
       FROM provider_skill_builder_availability
       WHERE agency_id = ?
         AND provider_id IN (${placeholders})
       ORDER BY provider_id ASC,
                FIELD(day_of_week,'Monday','Tuesday','Wednesday','Thursday','Friday','Saturday','Sunday'),
                start_time ASC`,
      [agencyId, ...ids]
    );

    const byId = new Map(providers.map((p) => [Number(p.id), p]));
    for (const b of blockRows || []) {
      const p = byId.get(Number(b.provider_id));
      if (!p) continue;
      p.blocks.push({
        dayOfWeek: b.day_of_week,
        blockType: b.block_type,
        startTime: String(b.start_time || '').slice(0, 5),
        endTime: String(b.end_time || '').slice(0, 5),
        departFrom: String(b.depart_from || '').trim(),
        departTime: b.depart_time ? String(b.depart_time).slice(0, 5) : '',
        isBooked: b.is_booked === true || b.is_booked === 1 || b.is_booked === '1'
      });
    }

    res.json({
      ok: true,
      agencyId,
      weekStart,
      organization: organizationFilter,
      providers,
      settings: sbSettings
    });
  } catch (e) {
    next(e);
  }
};

export const getSkillBuilderSettings = async (req, res, next) => {
  try {
    const agencyId = await resolveAgencyId(req);
    if (!(await requireAgencyMembership(req, res, agencyId))) return;
    const allowed = await canAccessSkillBuilderAdmin(req);
    if (!allowed) return res.status(403).json({ error: { message: 'Access denied' } });

    const settings = await getAgencySkillBuilderSettings(agencyId);
    res.json({ ok: true, agencyId, settings });
  } catch (e) {
    next(e);
  }
};

export const putSkillBuilderSettings = async (req, res, next) => {
  try {
    const agencyId = await resolveAgencyId(req);
    if (!(await requireAgencyMembership(req, res, agencyId))) return;
    const allowed = await canAccessSkillBuilderAdmin(req);
    if (!allowed) return res.status(403).json({ error: { message: 'Access denied' } });

    const rawForce = req.body?.forceConfirmEnabled;
    const rawHours = req.body?.requiredHoursPerWeek;

    if (rawForce === undefined && rawHours === undefined) {
      return res.status(400).json({ error: { message: 'Provide forceConfirmEnabled and/or requiredHoursPerWeek' } });
    }

    const current = await getAgencySkillBuilderSettings(agencyId);
    const forceConfirmEnabled =
      rawForce === undefined ? current.forceConfirmEnabled : !!(rawForce === true || rawForce === 1 || rawForce === '1' || rawForce === 'true');
    const requiredHoursPerWeek =
      rawHours === undefined
        ? current.requiredHoursPerWeek
        : Math.max(1, Math.min(40, parseInt(rawHours, 10) || 6));

    try {
      await pool.execute(
        `INSERT INTO agency_skill_builder_settings (agency_id, force_confirm_enabled, required_hours_per_week)
         VALUES (?, ?, ?)
         ON DUPLICATE KEY UPDATE
           force_confirm_enabled = VALUES(force_confirm_enabled),
           required_hours_per_week = VALUES(required_hours_per_week)`,
        [agencyId, forceConfirmEnabled ? 1 : 0, requiredHoursPerWeek]
      );
    } catch (e) {
      if (e?.code === 'ER_NO_SUCH_TABLE') {
        return res.status(503).json({ error: { message: 'Settings table not yet migrated. Run migration 694.' } });
      }
      throw e;
    }

    res.json({ ok: true, agencyId, settings: { forceConfirmEnabled, requiredHoursPerWeek } });
  } catch (e) {
    next(e);
  }
};

export const listOfficeAvailabilityRequests = async (req, res, next) => {
  try {
    if (!canManageAvailability(req.user?.role)) return res.status(403).json({ error: { message: 'Access denied' } });

    const status = String(req.query.status || 'PENDING').toUpperCase();
    const allowedStatus = new Set(['PENDING', 'ASSIGNED', 'CANCELLED']);
    const st = allowedStatus.has(status) ? status : 'PENDING';

    // allAgencies=1 (default for multi-tenant CPAs): every agency the actor can access.
    // Otherwise fall back to a single agencyId (legacy / explicit filter).
    const wantAll =
      String(req.query.allAgencies || '').trim() === '1' ||
      String(req.query.scope || '').trim().toLowerCase() === 'mine';
    let agencyIds = [];
    if (wantAll) {
      if (req.user?.role === 'super_admin') {
        // Platform admins see every agency with matching requests (CPA multi-tenant parity while testing).
        const [agencyRows] = await pool.execute(
          `SELECT DISTINCT agency_id AS id
           FROM provider_office_availability_requests
           WHERE status = ?
           ORDER BY agency_id ASC
           LIMIT 200`,
          [st]
        );
        agencyIds = (agencyRows || []).map((a) => Number(a.id)).filter((n) => Number.isInteger(n) && n > 0);
        if (!agencyIds.length) {
          const fallback = await resolveAgencyId(req);
          if (fallback) agencyIds = [fallback];
        }
      } else {
        const memberships = await User.getAgencies(req.user.id).catch(() => []);
        agencyIds = (memberships || []).map((a) => Number(a.id)).filter((n) => Number.isInteger(n) && n > 0);
      }
    } else {
      const agencyId = await resolveAgencyId(req);
      if (!(await requireAgencyMembership(req, res, agencyId))) return;
      agencyIds = [agencyId];
    }

    if (!agencyIds.length) {
      return res.status(400).json({ error: { message: 'No accessible agencies for office approvals' } });
    }

    const placeholders = agencyIds.map(() => '?').join(',');
    const [rows] = await pool.execute(
      `SELECT r.*,
              u.first_name AS provider_first_name,
              u.last_name AS provider_last_name,
              a.name AS agency_name
       FROM provider_office_availability_requests r
       JOIN users u ON u.id = r.provider_id
       LEFT JOIN agencies a ON a.id = r.agency_id
       WHERE r.agency_id IN (${placeholders})
         AND r.status = ?
       ORDER BY r.created_at DESC
       LIMIT 500`,
      [...agencyIds, st]
    );

    const out = [];
    const reqIds = [...new Set((rows || []).map((r) => r.id).filter(Boolean))];
    const slotsByRequestId = new Map();
    if (reqIds.length) {
      const reqPlaceholders = reqIds.map(() => '?').join(',');
      let allSlotRows = [];
      try {
        [allSlotRows] = await pool.execute(
          `SELECT s.request_id, s.weekday, s.start_hour, s.end_hour, s.room_id,
                  rm.location_id AS room_office_location_id,
                  rm.room_number, rm.label AS room_label,
                  ol.name AS office_name
           FROM provider_office_availability_request_slots s
           LEFT JOIN office_rooms rm ON rm.id = s.room_id
           LEFT JOIN office_locations ol ON ol.id = rm.location_id
           WHERE s.request_id IN (${reqPlaceholders})
           ORDER BY s.request_id ASC, s.weekday ASC, s.start_hour ASC`,
          reqIds
        );
      } catch (slotErr) {
        if (slotErr?.code === 'ER_BAD_FIELD_ERROR' || slotErr?.errno === 1054) {
          [allSlotRows] = await pool.execute(
            `SELECT s.request_id, s.weekday, s.start_hour, s.end_hour
             FROM provider_office_availability_request_slots s
             WHERE s.request_id IN (${reqPlaceholders})
             ORDER BY s.request_id ASC, s.weekday ASC, s.start_hour ASC`,
            reqIds
          );
          allSlotRows = (allSlotRows || []).map((s) => ({ ...s, room_id: null, room_office_location_id: null }));
        } else {
          throw slotErr;
        }
      }
      for (const s of allSlotRows || []) {
        const rid = Number(s.request_id);
        if (!slotsByRequestId.has(rid)) slotsByRequestId.set(rid, []);
        slotsByRequestId.get(rid).push(s);
      }
    }
    for (const r of rows || []) {
      const slotRows = slotsByRequestId.get(Number(r.id)) || [];
      const prefIds = (() => {
        const raw = r.preferred_office_ids_json;
        if (Array.isArray(raw)) return raw;
        if (raw && typeof raw === 'object') return [];
        if (!raw) return [];
        try {
          const parsed = JSON.parse(String(raw));
          return Array.isArray(parsed) ? parsed : [];
        } catch {
          return [];
        }
      })();
      const requestedRecurrence = normalizeOfficeRequestRecurrence({
        recurrenceRaw: r.requested_frequency,
        occurrenceCountRaw: r.requested_occurrence_count
      });
      const slots = (slotRows || []).map((s) => ({
        weekday: s.weekday,
        startHour: s.start_hour,
        endHour: s.end_hour,
        roomId: s.room_id ? Number(s.room_id) : null,
        officeLocationId: s.room_office_location_id ? Number(s.room_office_location_id) : null,
        officeName: s.office_name || null,
        roomLabel: s.room_id
          ? `${s.room_number ? `#${s.room_number} ` : ''}${s.room_label || `Room ${s.room_id}`}`.trim()
          : null
      }));
      const primaryOfficeId =
        slots.find((s) => s.officeLocationId)?.officeLocationId ||
        (Array.isArray(prefIds) && prefIds[0] ? Number(prefIds[0]) : null) ||
        null;
      const primaryOfficeName =
        slots.find((s) => s.officeName)?.officeName || null;
      out.push({
        id: r.id,
        agencyId: r.agency_id,
        agencyName: r.agency_name || null,
        providerId: r.provider_id,
        providerName: `${r.provider_first_name || ''} ${r.provider_last_name || ''}`.trim(),
        preferredOfficeIds: prefIds,
        preferredRooms: readPreferredRooms(r.preferred_rooms_json),
        officeLocationId: primaryOfficeId,
        officeName: primaryOfficeName,
        notes: r.notes || '',
        status: r.status,
        createdAt: r.created_at,
        requestedFrequency: requestedRecurrence.recurrence,
        requestedOccurrenceCount: requestedRecurrence.occurrenceCount,
        requestedStartDate: normalizeYmd(r.requested_start_date || r.created_at) || null,
        slots
      });
    }

    // Resolve office names for preferred-only requests (no room yet).
    const missingOfficeIds = [...new Set(
      out
        .filter((r) => !r.officeName && r.officeLocationId)
        .map((r) => Number(r.officeLocationId))
        .filter((n) => Number.isInteger(n) && n > 0)
    )];
    if (missingOfficeIds.length) {
      const [olRows] = await pool.execute(
        `SELECT id, name FROM office_locations WHERE id IN (${missingOfficeIds.map(() => '?').join(',')})`,
        missingOfficeIds
      );
      const nameById = new Map((olRows || []).map((o) => [Number(o.id), String(o.name || '')]));
      for (const r of out) {
        if (!r.officeName && r.officeLocationId) {
          r.officeName = nameById.get(Number(r.officeLocationId)) || null;
        }
      }
    }

    res.json(out);
  } catch (e) {
    next(e);
  }
};

export const getOfficeRequestAssignmentOptions = async (req, res, next) => {
  try {
    const agencyId = await resolveAgencyId(req);
    if (!(await requireAgencyMembership(req, res, agencyId))) return;
    if (!canManageAvailability(req.user?.role)) return res.status(403).json({ error: { message: 'Access denied' } });

    const requestId = parseIntSafe(req.params.id);
    if (!requestId) return res.status(400).json({ error: { message: 'Request id is required' } });

    const [reqRows] = await pool.execute(
      `SELECT id, agency_id, provider_id, preferred_office_ids_json, requested_frequency, requested_occurrence_count, requested_start_date, status
       FROM provider_office_availability_requests
       WHERE id = ? AND agency_id = ?
       LIMIT 1`,
      [requestId, agencyId]
    );
    const reqRow = reqRows?.[0] || null;
    if (!reqRow) return res.status(404).json({ error: { message: 'Request not found' } });

    const [slotRowsRaw] = await pool.execute(
      `SELECT s.weekday, s.start_hour, s.end_hour, s.room_id, rm.location_id AS room_office_location_id
       FROM provider_office_availability_request_slots s
       LEFT JOIN office_rooms rm ON rm.id = s.room_id
       WHERE s.request_id = ?
       ORDER BY s.weekday ASC, s.start_hour ASC`,
      [requestId]
    );
    const slotRows = Array.isArray(slotRowsRaw) ? slotRowsRaw : [];
    if (!slotRows.length) {
      return res.json({
        requestId,
        requestedRecurrence: 'ONCE',
        requestedOccurrenceCount: 1,
        slot: null,
        options: [],
        summary: { availableNowCount: 0, hasAnyFuture: false, earliestAvailableInWeeks: null }
      });
    }

    const firstSlot = slotRows[0];
    const slot = {
      weekday: Number(firstSlot.weekday),
      startHour: Number(firstSlot.start_hour),
      endHour: Number(firstSlot.end_hour)
    };
    const providerSpecifiedRoomId = Number(
      slotRows.find((s) => Number(s.room_id || 0) > 0)?.room_id || 0
    ) || null;
    const providerSpecifiedOfficeId = Number(
      slotRows.find((s) => Number(s.room_office_location_id || 0) > 0)?.room_office_location_id || 0
    ) || null;
    const providerSpecifiedRoom = !!providerSpecifiedRoomId;

    const preferredOfficeIds = (() => {
      const raw = reqRow.preferred_office_ids_json;
      if (Array.isArray(raw)) return raw.map((x) => Number(x)).filter((n) => Number.isInteger(n) && n > 0);
      if (!raw) return [];
      try {
        const parsed = JSON.parse(String(raw));
        return Array.isArray(parsed) ? parsed.map((x) => Number(x)).filter((n) => Number.isInteger(n) && n > 0) : [];
      } catch {
        return [];
      }
    })();
    // Scope alternatives:
    // - preferred offices when the provider listed them
    // - otherwise, if a specific room/office was requested, stay in that office (don't surface unrelated buildings)
    // - otherwise scan all agency offices
    const agencyOfficeIds = await OfficeLocationAgency.listOfficeIdsForAgencies([agencyId]);
    const officeIds = (() => {
      if (preferredOfficeIds.length) {
        const set = new Set(preferredOfficeIds.map((n) => Number(n)).filter((n) => Number.isInteger(n) && n > 0));
        if (providerSpecifiedOfficeId) set.add(providerSpecifiedOfficeId);
        return [...set];
      }
      if (providerSpecifiedOfficeId) return [providerSpecifiedOfficeId];
      return agencyOfficeIds;
    })();
    if (!officeIds.length) {
      return res.json({
        requestId,
        requestedRecurrence: String(reqRow.requested_frequency || 'ONCE').toUpperCase(),
        requestedOccurrenceCount: Math.max(1, Number(reqRow.requested_occurrence_count || 1)),
        slot,
        requested: null,
        options: [],
        summary: {
          availableNowCount: 0,
          availableOfficeCount: 0,
          totalOffices: 0,
          hasAnyFuture: false,
          earliestAvailableInWeeks: null,
          providerSpecifiedRoom
        }
      });
    }

    const recurrence = normalizeOfficeRequestRecurrence({
      recurrenceRaw: req.query?.recurrence || reqRow.requested_frequency || 'ONCE',
      occurrenceCountRaw: req.query?.occurrenceCount || reqRow.requested_occurrence_count || 1
    });
    const requestStartDate = normalizeYmd(req.query?.startDate || reqRow.requested_start_date || new Date()) || toYmd(new Date());
    const stepDays = recurrenceStepDays(recurrence.recurrence);
    const occurrenceOffsets = Array.from({ length: recurrence.occurrenceCount }, (_, i) => i * stepDays);
    const maxShiftWeeks = 26;
    const maxSpanDays = (maxShiftWeeks * 7) + Math.max(...occurrenceOffsets, 0);
    const [tzRows] = await pool.execute(
      `SELECT id, timezone FROM office_locations WHERE id IN (${officeIds.map(() => '?').join(',')})`,
      officeIds
    );
    const tzByOfficeId = new Map(
      (tzRows || []).map((r) => [Number(r.id), String(r.timezone || '').trim() || 'America/Denver'])
    );
    const horizonStartCandidates = officeIds.map((id) =>
      mysqlDateTimeForDateHour(requestStartDate, slot.startHour, tzByOfficeId.get(Number(id)) || 'America/Denver')
    ).filter(Boolean);
    const horizonEndDate = addDaysYmd(requestStartDate, maxSpanDays + 1);
    const horizonEndCandidates = officeIds.map((id) =>
      mysqlDateTimeForDateHour(horizonEndDate, slot.endHour, tzByOfficeId.get(Number(id)) || 'America/Denver')
    ).filter(Boolean);
    const horizonStart = horizonStartCandidates.sort()[0] || mysqlDateTimeForDateHour(requestStartDate, slot.startHour, 'America/Denver');
    const horizonEnd = horizonEndCandidates.sort().slice(-1)[0]
      || mysqlDateTimeForDateHour(horizonEndDate, slot.endHour, 'America/Denver');

    const [roomRows] = await pool.execute(
      `SELECT r.id, r.location_id, r.room_number, r.label, ol.name AS office_name
       FROM office_rooms r
       JOIN office_locations ol ON ol.id = r.location_id
       WHERE r.location_id IN (${officeIds.map(() => '?').join(',')})
       ORDER BY ol.name ASC, r.room_number ASC, r.label ASC`,
      officeIds
    );
    const roomIds = (roomRows || []).map((r) => Number(r.id)).filter((n) => Number.isInteger(n) && n > 0);
    if (!roomIds.length) {
      return res.json({
        requestId,
        requestedRecurrence: recurrence.recurrence,
        requestedOccurrenceCount: recurrence.occurrenceCount,
        slot,
        requested: null,
        options: [],
        summary: {
          availableNowCount: 0,
          availableOfficeCount: 0,
          totalOffices: officeIds.length,
          hasAnyFuture: false,
          earliestAvailableInWeeks: null,
          providerSpecifiedRoom
        }
      });
    }

    const [eventRows] = await pool.execute(
      `SELECT room_id, start_at, end_at, status
       FROM office_events
       WHERE room_id IN (${roomIds.map(() => '?').join(',')})
         AND start_at < ?
         AND end_at > ?
         AND (status IS NULL OR UPPER(status) <> 'CANCELLED')`,
      [...roomIds, horizonEnd, horizonStart]
    );
    const [legacyRows] = await pool.execute(
      `SELECT room_id, start_at, end_at
       FROM office_room_assignments
       WHERE room_id IN (${roomIds.map(() => '?').join(',')})
         AND start_at < ?
         AND (end_at IS NULL OR end_at > ?)`,
      [...roomIds, horizonEnd, horizonStart]
    );
    const [standingRows] = await pool.execute(
      `SELECT room_id, provider_id, weekday, hour, is_active, availability_mode, available_since_date, temporary_until_date
       FROM office_standing_assignments
       WHERE room_id IN (${roomIds.map(() => '?').join(',')})
         AND is_active = TRUE
         AND weekday = ?
         AND hour >= ?
         AND hour < ?`,
      [...roomIds, slot.weekday, slot.startHour, slot.endHour]
    );

    const overlaps = (startAt, endAt, rowStart, rowEnd) => {
      const s = normalizeMysqlDateTime(rowStart);
      const e = normalizeMysqlDateTime(rowEnd) || '9999-12-31 23:59:59';
      return s < endAt && e > startAt;
    };
    const isStandingActiveOnDate = (row, dateYmd) => {
      const since = normalizeYmd(row.available_since_date);
      const until = normalizeYmd(row.temporary_until_date);
      if (since && dateYmd < since) return false;
      if (until && dateYmd > until) return false;
      return true;
    };
    const roomOfficeById = new Map(
      (roomRows || []).map((r) => [Number(r.id), Number(r.location_id)])
    );
    const isRoomAvailableForStartDate = (roomId, startDateYmd) => {
      const officeTz = tzByOfficeId.get(Number(roomOfficeById.get(Number(roomId)))) || 'America/Denver';
      for (const offset of occurrenceOffsets) {
        const dateYmd = addDaysYmd(startDateYmd, offset);
        if (!dateYmd) return false;
        for (let h = slot.startHour; h < slot.endHour; h++) {
          const startAt = mysqlDateTimeForDateHour(dateYmd, h, officeTz);
          const endAt = mysqlDateTimeForDateHour(dateYmd, h + 1, officeTz);
          const blockedByEvents = (eventRows || []).some((e) => Number(e.room_id) === Number(roomId) && overlaps(startAt, endAt, e.start_at, e.end_at));
          if (blockedByEvents) return false;
          const blockedByLegacy = (legacyRows || []).some((e) => Number(e.room_id) === Number(roomId) && overlaps(startAt, endAt, e.start_at, e.end_at));
          if (blockedByLegacy) return false;
          const blockedByStanding = (standingRows || []).some((s) =>
            Number(s.room_id) === Number(roomId)
            && Number(s.weekday) === Number(slot.weekday)
            && Number(s.hour) === Number(h)
            && isStandingActiveOnDate(s, dateYmd)
          );
          if (blockedByStanding) return false;
        }
      }
      return true;
    };

    const optionsAll = [];
    for (const room of roomRows || []) {
      const roomId = Number(room.id);
      let firstAvailableInWeeks = null;
      let firstAvailableStartDate = null;
      for (let shiftWeeks = 0; shiftWeeks <= maxShiftWeeks; shiftWeeks++) {
        const startDateYmd = addDaysYmd(requestStartDate, shiftWeeks * 7);
        if (!startDateYmd) continue;
        if (isRoomAvailableForStartDate(roomId, startDateYmd)) {
          firstAvailableInWeeks = shiftWeeks;
          firstAvailableStartDate = startDateYmd;
          break;
        }
      }
      optionsAll.push({
        officeId: Number(room.location_id),
        officeName: String(room.office_name || ''),
        roomId,
        roomLabel: `${room.room_number ? `#${room.room_number} ` : ''}${room.label || `Room ${roomId}`}`.trim(),
        isAvailableNow: firstAvailableInWeeks === 0,
        firstAvailableInWeeks,
        firstAvailableStartDate
      });
    }

    const availableNow = optionsAll.filter((o) => o.isAvailableNow);
    const future = optionsAll.filter((o) => Number.isInteger(o.firstAvailableInWeeks) && o.firstAvailableInWeeks > 0);
    const earliest = future.length ? Math.min(...future.map((o) => o.firstAvailableInWeeks)) : null;
    const availableOfficeIds = new Set(availableNow.map((o) => Number(o.officeId)));
    const totalOffices = new Set(optionsAll.map((o) => Number(o.officeId))).size;
    const requestedRoom = providerSpecifiedRoomId
      ? (optionsAll.find((o) => Number(o.roomId) === providerSpecifiedRoomId) || null)
      : null;
    const requested = requestedRoom
      ? {
          officeId: requestedRoom.officeId,
          officeName: requestedRoom.officeName,
          roomId: requestedRoom.roomId,
          roomLabel: requestedRoom.roomLabel,
          isAvailableNow: !!requestedRoom.isAvailableNow
        }
      : providerSpecifiedRoomId
        ? {
            officeId: providerSpecifiedOfficeId,
            officeName: '',
            roomId: providerSpecifiedRoomId,
            roomLabel: `Room ${providerSpecifiedRoomId}`,
            isAvailableNow: false
          }
        : null;

    // Alternatives for reassignment: available rooms now, excluding the already-requested room.
    const options = availableNow.filter((o) => Number(o.roomId) !== Number(providerSpecifiedRoomId || 0));

    return res.json({
      requestId,
      requestedRecurrence: recurrence.recurrence,
      requestedOccurrenceCount: recurrence.occurrenceCount,
      slot,
      requested,
      options,
      unavailableOffices: (roomRows || [])
        .reduce((acc, room) => {
          const officeId = Number(room.location_id);
          if (!officeId || availableOfficeIds.has(officeId)) return acc;
          if (acc.some((x) => Number(x.officeId) === officeId)) return acc;
          // Only list as unavailable when it was in preferred scope or is the requested office.
          // Avoid dumping every random agency office when preferences are set.
          if (preferredOfficeIds.length && !preferredOfficeIds.includes(officeId) && officeId !== providerSpecifiedOfficeId) {
            return acc;
          }
          acc.push({ officeId, officeName: String(room.office_name || '') });
          return acc;
        }, []),
      summary: {
        availableNowCount: availableNow.length,
        availableOfficeCount: availableOfficeIds.size,
        totalOffices,
        hasAnyFuture: future.length > 0,
        earliestAvailableInWeeks: earliest,
        providerSpecifiedRoom
      }
    });
  } catch (e) {
    next(e);
  }
};

export const assignTemporaryOfficeFromRequest = (req,res,next) => runOfficeDecision(req,res,next,{source:'intake',action:'approve',handler:assignTemporaryOfficeFromRequestImpl});
const assignTemporaryOfficeFromRequestImpl = async (req, res, next) => {
  try {
    if (!req.user?.id) return res.status(401).json({ error: { message: 'Authentication required' } });
    const agencyId = await resolveAgencyId(req);
    if (!(await requireAgencyMembership(req, res, agencyId))) return;
    if (!canManageAvailability(req.user?.role)) return res.status(403).json({ error: { message: 'Access denied' } });

    const requestId = parseIntSafe(req.params.id);
    const officeId = parseIntSafe(req.body?.officeId);
    const roomId = parseIntSafe(req.body?.roomId);
    let weekday = parseIntSafe(req.body?.weekday);
    let hour = parseIntSafe(req.body?.hour);
    const endHourRaw = parseIntSafe(req.body?.endHour);
    let endHour = (endHourRaw != null && endHourRaw > hour) ? endHourRaw : hour + 1;
    if (!requestId || !officeId || !roomId || weekday === null || hour === null) {
      return res.status(400).json({ error: { message: 'requestId, officeId, roomId, weekday, and hour are required' } });
    }
    if (!(weekday >= 0 && weekday <= 6)) return res.status(400).json({ error: { message: 'weekday must be 0..6' } });
    if (!(hour >= 0 && hour <= 23)) return res.status(400).json({ error: { message: 'hour must be 0..23' } });
    if (!(endHour > hour && endHour <= 24)) return res.status(400).json({ error: { message: 'endHour must be greater than hour and at most 24' } });

    const [officeTzRows] = await pool.execute(
      `SELECT timezone FROM office_locations WHERE id = ? LIMIT 1`,
      [officeId]
    );
    const officeTz = String(officeTzRows?.[0]?.timezone || '').trim() || 'America/Denver';

    // Ensure office belongs to agency (multi-agency office support)
    const okOffice = await OfficeLocationAgency.userHasAccess({ officeLocationId: officeId, agencyIds: [agencyId] });
    if (!okOffice) return res.status(400).json({ error: { message: 'Office is not available for this agency' } });

    // Ensure room belongs to office
    const [roomRows] = await pool.execute(
      `SELECT id, name, room_number, label
       FROM office_rooms
       WHERE id = ? AND location_id = ?
       LIMIT 1`,
      [roomId, officeId]
    );
    const roomRow = roomRows?.[0] || null;
    if (!roomRow) return res.status(400).json({ error: { message: 'Room does not belong to the selected office' } });

    const [reqRows] = await pool.execute(
      `SELECT *
       FROM provider_office_availability_requests
       WHERE id = ? AND agency_id = ?
       LIMIT 1`,
      [requestId, agencyId]
    );
    const reqRow = reqRows?.[0] || null;
    if (!reqRow) return res.status(404).json({ error: { message: 'Request not found' } });
    if (String(reqRow.status || '').toUpperCase() !== 'PENDING') {
      return res.status(409).json({ error: { message: 'Request is not pending' } });
    }

    const splitRequestIds = await splitPendingOfficeRequest(pool, {requestId, agencyId});
    if (splitRequestIds.length) {
      return res.status(409).json({error:{
        code:'OFFICE_REQUEST_SPLIT',
        message:'Each requested day/time now has its own pending request. Review and approve each one; no rooms have been assigned yet.',
        requestIds:splitRequestIds
      }});
    }

    const requestRecurrence = normalizeOfficeRequestRecurrence({
      recurrenceRaw: reqRow.requested_frequency ?? req.body?.requestedFrequency ?? req.body?.recurrence ?? null,
      occurrenceCountRaw: reqRow.requested_occurrence_count ?? req.body?.requestedOccurrenceCount ?? req.body?.bookedOccurrenceCount ?? req.body?.occurrenceCount ?? null
    });
    const bodyFreq = String(req.body?.assignedFrequency || '').toUpperCase();
    const hasRequestRecurrence =
      reqRow.requested_frequency != null
      || req.body?.requestedFrequency != null
      || req.body?.recurrence != null;
    const recurringFreqs = officeSlotSeriesService.RECURRING_FREQUENCIES || [
      'WEEKLY', 'BIWEEKLY', 'EVERY_3_WEEKS', 'EVERY_4_WEEKS', 'MONTHLY'
    ];
    let freq = recurringFreqs.includes(bodyFreq) ? bodyFreq : 'WEEKLY';
    if (hasRequestRecurrence) {
      const reqFreq = String(requestRecurrence.recurrence || 'ONCE').toUpperCase();
      freq = recurringFreqs.includes(reqFreq) ? reqFreq : 'WEEKLY';
    }
    const requestStartDate = req.officeApprovalWindow?.startDate || normalizeYmd(reqRow.requested_start_date) || toYmd(new Date());
    const recurrenceName = String(requestRecurrence.recurrence || 'ONCE').toUpperCase();
    // Weekly intake approvals are open-ended standing slots. The old UI defaulted
    // "weekly × 6" which wrote temporary_until_date and made Gini/Grace fall off
    // the calendar after ~6 weeks. Keep finite cutoffs only for ONCE / non-weekly cadences.
    let requestOccurrenceCount = requestRecurrence.occurrenceCount == null
      ? null
      : Math.max(1, Number(requestRecurrence.occurrenceCount || 1));
    if (recurrenceName === 'WEEKLY') {
      requestOccurrenceCount = null;
    }
    if (req.officeApprovalWindow) requestOccurrenceCount=req.officeApprovalWindow.occurrenceCount;
    const stepDays = officeSlotSeriesService.stepDaysForRecurrence(recurrenceName) || 7;
    let untilDate = null;
    if (recurrenceName === 'ONCE') {
      untilDate = requestStartDate;
    } else if (recurrenceName !== 'WEEKLY' && requestOccurrenceCount != null) {
      if (recurrenceName === 'MONTHLY') {
        untilDate = officeSlotSeriesService.addMonthsYmd(requestStartDate, Math.max(0, requestOccurrenceCount - 1));
      } else {
        const lastOccurrenceOffsetDays = Math.max(0, requestOccurrenceCount - 1) * stepDays;
        untilDate = toYmd(addDays(new Date(requestStartDate), lastOccurrenceOffsetDays));
      }
    }
    const materializeWeeks = recurrenceName === 'ONCE' ? 1
      : recurrenceName === 'EVERY_3_WEEKS' ? 36
        : (recurrenceName === 'EVERY_4_WEEKS' || recurrenceName === 'MONTHLY')
          ? Math.min(52, Math.max(12, (requestOccurrenceCount || 6) * 5))
          : recurrenceName === 'BIWEEKLY' ? 24
            : 12;

    const [submittedSlotRows] = await pool.execute(
      `SELECT weekday, start_hour, end_hour
       FROM provider_office_availability_request_slots
       WHERE request_id = ?
       ORDER BY weekday ASC, start_hour ASC`,
      [requestId]
    );
    const slotRows = Array.isArray(submittedSlotRows) ? submittedSlotRows : [];
    const rowCoversHour = (row, wd, h) =>
      Number(row?.weekday) === Number(wd)
      && Number(row?.start_hour) <= Number(h)
      && Number(row?.end_hour) > Number(h);
    const requestWindowCovered = (wd, startH, endH) => {
      for (let h = startH; h < endH; h++) {
        if (!slotRows.some((row) => rowCoversHour(row, wd, h))) return false;
      }
      return true;
    };

    // Defensive fallback for historical UI day-shift bugs:
    // if the submitted weekday/hour misses, but the request only has one slot window, trust stored slot.
    if (!requestWindowCovered(weekday, hour, endHour) && slotRows.length === 1) {
      const only = slotRows[0];
      weekday = Number(only.weekday);
      hour = Number(only.start_hour);
      endHour = Number(only.end_hour);
    }
    if (!requestWindowCovered(weekday, hour, endHour)) {
      return res.status(400).json({ error: { message: `Hour ${hour} is not within the submitted availability window` } });
    }

    if (slotRows.some(row => Number(row.weekday) !== weekday || Number(row.start_hour) < hour || Number(row.end_hour) > endHour)) {
      return res.status(400).json({error:{message:'Approve the full requested time range so that no requested hours are lost.'}});
    }

    assertOfficeRequestNotExpired({startDate:requestStartDate,recurrence:recurrenceName,endHour,timeZone:officeTz});

    const providerId = Number(reqRow.provider_id);

    // Pre-flight: check every occurrence date for conflicts before opening a transaction.
    // Delegates to the shared officeSlotSeries service so both approval paths stay in sync.
    const seriesCheck = await officeSlotSeriesService.validateOfficeSlotSeries({
      pool,
      providerId,
      roomId,
      officeLocationId: officeId,
      startDate: requestStartDate,
      weekday,
      startHour: hour,
      endHour,
      recurrence: recurrenceName,
      occurrenceCount: requestOccurrenceCount,
      officeTimeZone: officeTz
    });
    if (!seriesCheck.ok) {
      return res.status(seriesCheck.status).json({ error: seriesCheck.error });
    }

    // One-time requests on a slot owned by someone else's standing assignment:
    // borrow the open occurrence (book the requester for that day) without fighting the
    // physical unique key / deactivating the recurring owner's series.
    if (recurrenceName === 'ONCE') {
      const borrowHours = [];
      for (let h = hour; h < endHour; h++) {
        // eslint-disable-next-line no-await-in-loop
        const standingOwner = await OfficeStandingAssignment.findActiveBySlot({
          officeLocationId: officeId,
          roomId,
          weekday,
          hour: h
        });
        if (standingOwner?.id && Number(standingOwner.provider_id) !== providerId) {
          borrowHours.push({ h, standingOwner });
        }
      }

      if (borrowHours.length === (endHour - hour)) {
        const borrowEventIds = [];
        let otherStandingId = null;
        for (const { h, standingOwner } of borrowHours) {
          otherStandingId = Number(standingOwner.id);
          const startAt = mysqlDateTimeForDateHour(requestStartDate, h, officeTz);
          const endAt = mysqlDateTimeForDateHour(requestStartDate, h + 1, officeTz);
          if (!startAt || !endAt) {
            return res.status(400).json({ error: { message: 'Could not resolve office timezone slot bounds' } });
          }
          // eslint-disable-next-line no-await-in-loop
          const [occRows] = await pool.execute(
            `SELECT id, status, slot_state
             FROM office_events
             WHERE room_id = ?
               AND start_at < ?
               AND end_at > ?
               AND (status IS NULL OR UPPER(status) <> 'CANCELLED')
             ORDER BY id DESC
             LIMIT 1`,
            [roomId, endAt, startAt]
          );
          const occ = occRows?.[0] || null;
          const occStatus = String(occ?.status || '').toUpperCase();
          const occState = String(occ?.slot_state || '').toUpperCase();
          if (occ && (occStatus === 'BOOKED' || ['ASSIGNED_BOOKED', 'COMPANY_HOLD'].includes(occState))) {
            const ownerName = `${standingOwner.first_name || ''} ${standingOwner.last_name || ''}`.trim()
              || 'another provider';
            return res.status(409).json({
              error: {
                message: `Cannot approve — this room/time is already booked by ${ownerName} on ${requestStartDate}. Please choose a different room.`
              }
            });
          }

          let eventId = Number(occ?.id || 0) || null;
          if (!eventId) {
            // eslint-disable-next-line no-await-in-loop
            const created = await OfficeEvent.upsertSlotState({
              officeLocationId: officeId,
              roomId,
              startAt,
              endAt,
              slotState: 'ASSIGNED_AVAILABLE',
              standingAssignmentId: standingOwner.id,
              bookingPlanId: null,
              assignedProviderId: Number(standingOwner.provider_id),
              bookedProviderId: null,
              createdByUserId: req.user.id,
              replaceCancelled: true
            });
            eventId = Number(created?.id || 0) || null;
          }
          if (!eventId) {
            return res.status(500).json({ error: { message: 'Could not prepare office slot for one-time booking' } });
          }
          // eslint-disable-next-line no-await-in-loop
          const booked = await OfficeEvent.createIfRoomOpen({
            officeLocationId: officeId,
            roomId,
            startAt,
            endAt,
            assignedProviderId: Number(standingOwner.provider_id),
            bookedProviderId: providerId,
            createdByUserId: req.user.id,
            status: 'BOOKED',
            slotState: 'ASSIGNED_BOOKED',
            allowAssignedOfficeBorrow: true
          });
          try {
            // eslint-disable-next-line no-await-in-loop
            await pool.execute(
              `UPDATE office_events
               SET assigned_provider_id = ?, standing_assignment_id = ?, updated_at = CURRENT_TIMESTAMP
               WHERE id = ?`,
              [Number(standingOwner.provider_id), standingOwner.id, eventId]
            );
          } catch {
            // best-effort
          }
          if (booked?.id) borrowEventIds.push(Number(booked.id));
        }

        await pool.execute(
          `UPDATE provider_office_availability_requests
           SET status = 'ASSIGNED',
               resolved_office_location_id = ?,
               resolved_standing_assignment_id = ?,
               resolved_at = NOW(),
               resolved_by_user_id = ?,
               updated_at = CURRENT_TIMESTAMP
           WHERE id = ?`,
          [officeId, otherStandingId, req.user.id, requestId]
        );
        OfficeScheduleMaterializer.invalidateOffice(officeId);
        syncOfficeEventsToGoogleBestEffort(borrowEventIds).catch(() => {});
        return res.json({
          ok: true,
          borrowed: true,
          standingAssignmentId: otherStandingId,
          eventIds: borrowEventIds,
          message: 'One-time request approved on an open day of an existing recurring assignment.'
        });
      }
    }

    // Standing rows + booking plans use the shared OfficeStandingAssignment model
    // (handles orphan active-slot unique-key conflicts that previously surfaced as
    // raw MySQL Duplicate entry errors in the approve modal).
    const assignmentIds = [];
    for (let h = hour; h < endHour; h++) {
      // eslint-disable-next-line no-await-in-loop
      let standing;
      try {
        standing = await OfficeStandingAssignment.create({
          officeLocationId: officeId,
          roomId,
          providerId,
          weekday,
          hour: h,
          assignedFrequency: freq,
          createdByUserId: req.user.id
        });
      } catch (createErr) {
        if (createErr?.status === 409 || createErr?.code === 'STANDING_SLOT_CONFLICT') {
          const err = new Error(createErr.message || 'That office slot is already assigned.');
          err.status = 409;
          throw err;
        }
        throw createErr;
      }
      // eslint-disable-next-line no-await-in-loop
      standing = await OfficeStandingAssignment.update(standing.id, {
        is_active: true,
        availability_mode: recurrenceName === 'ONCE' ? 'TEMPORARY' : 'AVAILABLE',
        available_since_date: requestStartDate,
        temporary_until_date: untilDate,
        temporary_extension_count: 0,
        last_two_week_confirmed_at: new Date(),
        last_forfeit_warning_at: null
      }) || standing;

      const startAt = mysqlDateTimeForDateHour(requestStartDate, h, officeTz);
      const endAt = mysqlDateTimeForDateHour(requestStartDate, h + 1, officeTz);
      if (startAt && endAt) {
        // eslint-disable-next-line no-await-in-loop
        await pool.execute(
          `DELETE FROM office_events
           WHERE room_id = ?
             AND start_at = ?
             AND end_at = ?
             AND UPPER(COALESCE(status, '')) = 'CANCELLED'
             AND (assigned_provider_id = ? OR standing_assignment_id = ?)`,
          [roomId, startAt, endAt, providerId, standing.id]
        );
      }
      assignmentIds.push(standing.id);
    }

    const assignmentId = assignmentIds[0] || null;

    // Booking plan + materialization is blocking. If this fails, leave the request
    // PENDING so staff can retry — a standing row without a plan was the Gini vanish loop.
    const bookingFreq = recurringFreqs.includes(recurrenceName) ? recurrenceName : 'WEEKLY';
    try {
      for (const sid of assignmentIds) {
        // eslint-disable-next-line no-await-in-loop
        await upsertBookingPlanAndMaterialize({
          standingAssignmentId: sid,
          officeLocationId: officeId,
          bookedFrequency: bookingFreq,
          bookingStartDate: requestStartDate,
          activeUntilDate: untilDate,
          bookedOccurrenceCount: requestOccurrenceCount,
          createdByUserId: req.user.id,
          bookingOrigin: 'user',
          materializeWeeks
        });
      }
    } catch (planErr) {
      console.error('[assignTemporaryOfficeFromRequest] booking plan upsert failed', planErr?.message || planErr);
      const err = new Error(
        planErr?.message
          || 'Office slot was reserved but the weekly booking plan failed to save. Please try approving again.'
      );
      err.status = 500;
      throw err;
    }

    await pool.execute(
      `UPDATE provider_office_availability_requests
       SET status = 'ASSIGNED',
           resolved_office_location_id = ?,
           resolved_standing_assignment_id = ?,
           resolved_at = NOW(),
           resolved_by_user_id = ?,
           updated_at = CURRENT_TIMESTAMP
       WHERE id = ?`,
      [officeId, assignmentId, req.user.id, requestId]
    );

    if (assignmentIds.length) {
      const placeholders = assignmentIds.map(() => '?').join(',');
      const [syncRows] = await pool.execute(
        `SELECT id
         FROM office_events
         WHERE standing_assignment_id IN (${placeholders})
           AND start_at >= ?
           AND UPPER(COALESCE(slot_state, '')) = 'ASSIGNED_BOOKED'
           AND (status IS NULL OR UPPER(status) <> 'CANCELLED')`,
        [...assignmentIds, `${requestStartDate} 00:00:00`]
      );
      const eventIds = (syncRows || []).map((r) => Number(r.id)).filter((n) => n > 0);
      if (eventIds.length) {
        syncOfficeEventsToGoogleBestEffort(eventIds).catch(() => {});
      }
    }


    // The shared office approval workflow sends the decision notification.

    res.json({
      ok: true,
      assignmentId,
      assignmentIds,
      assignedFrequency: freq,
      requestedRecurrence: requestRecurrence.recurrence,
      requestedOccurrenceCount: requestOccurrenceCount,
      requestedStartDate: requestStartDate,
      temporaryUntilDate: untilDate
    });
  } catch (e) {
    const rawMsg = e?.message || String(e);
    const sqlMsg = e?.sqlMessage || e?.sqlState || null;
    console.error('[assignTemporaryOfficeFromRequest]', rawMsg, e?.code, e?.errno, sqlMsg);
    const isDup = e?.code === 'ER_DUP_ENTRY' || e?.errno === 1062
      || /Duplicate entry/i.test(rawMsg);
    const status = isDup
      ? 409
      : (Number(e?.status) >= 400 && Number(e?.status) < 600 ? Number(e.status) : 500);
    const msg = isDup
      ? 'That office slot is already assigned. Choose a different room or time, or clear the existing assignment first.'
      : (rawMsg || 'Assign failed');
    const payload = {
      error: {
        message: msg,
        ...(config.nodeEnv === 'development' && sqlMsg && { sqlMessage: sqlMsg }),
        ...(config.nodeEnv === 'development' && e?.code && { code: e.code })
      }
    };
    return res.status(status).json(payload);
  }
};

export const denyOfficeAvailabilityRequest = (req,res,next) => runOfficeDecision(req,res,next,{source:'intake',action:'deny',handler:denyOfficeAvailabilityRequestImpl});
const denyOfficeAvailabilityRequestImpl = async (req, res, next) => {
  try {
    const agencyId = await resolveAgencyId(req);
    if (!(await requireAgencyMembership(req, res, agencyId))) return;
    if (!canManageAvailability(req.user?.role)) return res.status(403).json({ error: { message: 'Access denied' } });

    const requestId = parseIntSafe(req.params.id);
    if (!requestId) return res.status(400).json({ error: { message: 'Request ID is required' } });

    const [reqRows] = await pool.execute(
      `SELECT id, status FROM provider_office_availability_requests
       WHERE id = ? AND agency_id = ? LIMIT 1`,
      [requestId, agencyId]
    );
    const reqRow = reqRows?.[0] || null;
    if (!reqRow) return res.status(404).json({ error: { message: 'Request not found' } });
    if (String(reqRow.status || '').toUpperCase() !== 'PENDING') {
      return res.status(409).json({ error: { message: 'Request is not pending (already approved or denied)' } });
    }

    await pool.execute(
      `UPDATE provider_office_availability_requests
       SET status = 'CANCELLED',
           resolved_at = NOW(),
           resolved_by_user_id = ?,
           updated_at = CURRENT_TIMESTAMP
       WHERE id = ?`,
      [req.user.id, requestId]
    );


    res.json({ ok: true });
  } catch (e) {
    next(e);
  }
};

export const denySchoolAvailabilityRequest = async (req, res, next) => {
  try {
    const agencyId = await resolveAgencyId(req);
    if (!(await requireAgencyMembership(req, res, agencyId))) return;
    if (!canManageAvailability(req.user?.role)) return res.status(403).json({ error: { message: 'Access denied' } });

    const requestId = parseIntSafe(req.params.id);
    if (!requestId) return res.status(400).json({ error: { message: 'Request ID is required' } });

    const [reqRows] = await pool.execute(
      `SELECT id, status, provider_id
       FROM provider_school_availability_requests
       WHERE id = ? AND agency_id = ?
       LIMIT 1`,
      [requestId, agencyId]
    );
    const reqRow = reqRows?.[0] || null;
    if (!reqRow) return res.status(404).json({ error: { message: 'Request not found' } });
    if (String(reqRow.status || '').toUpperCase() !== 'PENDING') {
      return res.status(409).json({ error: { message: 'Request is not pending (already approved or denied)' } });
    }

    await pool.execute(
      `UPDATE provider_school_availability_requests
       SET status = 'CANCELLED',
           resolved_at = NOW(),
           resolved_by_user_id = ?,
           updated_at = CURRENT_TIMESTAMP
       WHERE id = ?`,
      [req.user.id, requestId]
    );

    try {
      await Notification.markAllAsResolvedForFilter(agencyId, {
        relatedEntityType: 'provider_school_availability_request',
        relatedEntityId: requestId
      });
    } catch { /* non-blocking */ }
    try {
      const providerUserId = Number(reqRow.provider_id);
      if (providerUserId) {
        await Notification.create({
          type: 'school_availability_request_denied',
          severity: 'info',
          title: 'School day request denied',
          message: 'Your school availability request was not approved. Contact your administrator if you have questions.',
          userId: providerUserId,
          agencyId,
          relatedEntityType: 'provider_school_availability_request',
          relatedEntityId: requestId,
          actorUserId: req.user.id
        });
      }
    } catch { /* non-blocking */ }

    res.json({ ok: true });
  } catch (e) {
    next(e);
  }
};

export const withdrawMySchoolAvailabilityRequest = async (req, res, next) => {
  try {
    const agencyId = await resolveAgencyId(req);
    if (!(await requireAgencyMembership(req, res, agencyId))) return;
    const providerId = Number(req.user?.id || 0);
    if (!providerId) return res.status(401).json({ error: { message: 'Unauthorized' } });

    const requestId = parseIntSafe(req.params.id);
    if (!requestId) return res.status(400).json({ error: { message: 'Request ID is required' } });

    const [reqRows] = await pool.execute(
      `SELECT id, status, provider_id, request_kind
       FROM provider_school_availability_requests
       WHERE id = ? AND agency_id = ?
       LIMIT 1`,
      [requestId, agencyId]
    );
    const reqRow = reqRows?.[0] || null;
    if (!reqRow) return res.status(404).json({ error: { message: 'Request not found' } });
    if (Number(reqRow.provider_id) !== providerId) {
      return res.status(403).json({ error: { message: 'You can only withdraw your own requests' } });
    }
    if (String(reqRow.status || '').toUpperCase() !== 'PENDING') {
      return res.status(409).json({ error: { message: 'Request is not pending' } });
    }

    await pool.execute(
      `UPDATE provider_school_availability_requests
       SET status = 'CANCELLED',
           resolved_at = NOW(),
           resolved_by_user_id = ?,
           updated_at = CURRENT_TIMESTAMP
       WHERE id = ?`,
      [providerId, requestId]
    );

    try {
      await Notification.markAllAsResolvedForFilter(agencyId, {
        relatedEntityType: 'provider_school_availability_request',
        relatedEntityId: requestId
      });
    } catch { /* non-blocking */ }

    res.json({ ok: true });
  } catch (e) {
    next(e);
  }
};

export const unrequestAllMyAvailabilityRequests = async (req, res, next) => {
  let conn = null;
  try {
    const providerId = Number(req.user?.id || 0);
    if (!providerId) return res.status(401).json({ error: { message: 'Unauthorized' } });
    const agencyId = parseIntSafe(req.body?.agencyId ?? req.query?.agencyId);

    conn = await pool.getConnection();
    await conn.beginTransaction();

    // Collect pending IDs before cancelling so we can resolve their notifications
    let officeIdsSql = `SELECT id, agency_id FROM provider_office_availability_requests WHERE provider_id = ? AND status = 'PENDING'`;
    const officeIdArgs = [providerId];
    if (agencyId) {
      officeIdsSql += ' AND agency_id = ?';
      officeIdArgs.push(agencyId);
    }
    const [pendingOfficeRows] = await conn.execute(officeIdsSql, officeIdArgs);

    let officeSql = `
      UPDATE provider_office_availability_requests
      SET status = 'CANCELLED',
          resolved_at = NOW(),
          resolved_by_user_id = ?,
          updated_at = CURRENT_TIMESTAMP
      WHERE provider_id = ?
        AND status = 'PENDING'
    `;
    const officeArgs = [providerId, providerId];
    if (agencyId) {
      officeSql += ' AND agency_id = ?';
      officeArgs.push(agencyId);
    }
    const [officeResult] = await conn.execute(officeSql, officeArgs);

    let schoolIdsSql = `SELECT id, agency_id FROM provider_school_availability_requests WHERE provider_id = ? AND status = 'PENDING' AND request_kind = 'additional_hours'`;
    const schoolIdArgs = [providerId];
    if (agencyId) {
      schoolIdsSql += ' AND agency_id = ?';
      schoolIdArgs.push(agencyId);
    }
    const [pendingSchoolRows] = await conn.execute(schoolIdsSql, schoolIdArgs);

    let schoolSql = `
      UPDATE provider_school_availability_requests
      SET status = 'CANCELLED',
          resolved_at = NOW(),
          resolved_by_user_id = ?,
          updated_at = CURRENT_TIMESTAMP
      WHERE provider_id = ?
        AND status = 'PENDING'
        AND request_kind = 'additional_hours'
    `;
    const schoolArgs = [providerId, providerId];
    if (agencyId) {
      schoolSql += ' AND agency_id = ?';
      schoolArgs.push(agencyId);
    }
    const [schoolResult] = await conn.execute(schoolSql, schoolArgs);

    await conn.commit();

    // Resolve admin notifications for every cancelled request so they disappear from feeds
    for (const row of (pendingOfficeRows || [])) {
      try {
        await Notification.markAllAsResolvedForFilter(row.agency_id, {
          relatedEntityType: 'provider_office_availability_request',
          relatedEntityId: row.id
        });
      } catch { /* non-blocking */ }
    }
    for (const row of (pendingSchoolRows || [])) {
      try {
        await Notification.markAllAsResolvedForFilter(row.agency_id, {
          relatedEntityType: 'provider_school_availability_request',
          relatedEntityId: row.id
        });
      } catch { /* non-blocking */ }
    }

    res.json({
      ok: true,
      cancelledOfficeRequests: Number(officeResult?.affectedRows || 0),
      cancelledSchoolRequests: Number(schoolResult?.affectedRows || 0)
    });
  } catch (e) {
    if (conn) {
      try { await conn.rollback(); } catch { /* ignore */ }
    }
    next(e);
  } finally {
    if (conn) conn.release();
  }
};

export const listSchoolAvailabilityRequests = async (req, res, next) => {
  try {
    const agencyId = await resolveAgencyId(req);
    if (!(await requireAgencyMembership(req, res, agencyId))) return;
    if (!canManageAvailability(req.user?.role)) return res.status(403).json({ error: { message: 'Access denied' } });

    const status = String(req.query.status || 'PENDING').toUpperCase();
    const allowedStatus = new Set(['PENDING', 'ASSIGNED', 'CANCELLED']);
    const st = allowedStatus.has(status) ? status : 'PENDING';
    const requestKind = req.query.requestKind
      ? normalizeSchoolRequestKind(req.query.requestKind)
      : null;

    let sql = `
      SELECT r.*,
              u.first_name AS provider_first_name,
              u.last_name AS provider_last_name
       FROM provider_school_availability_requests r
       JOIN users u ON u.id = r.provider_id
       WHERE r.agency_id = ?
         AND r.status = ?`;
    const args = [agencyId, st];
    if (requestKind) {
      sql += ' AND r.request_kind = ?';
      args.push(requestKind);
    }
    sql += ' ORDER BY r.created_at DESC LIMIT 500';

    const [rows] = await pool.execute(sql, args);

    const out = [];
    for (const r of rows || []) {
      const [blockRows] = await pool.execute(
        `SELECT day_of_week, block_type, start_time, end_time
         FROM provider_school_availability_request_blocks
         WHERE request_id = ?
         ORDER BY FIELD(day_of_week,'Monday','Tuesday','Wednesday','Thursday','Friday','Saturday','Sunday'), start_time ASC`,
        [r.id]
      );
      const preferredSchoolOrgIds = (() => {
        try {
          const raw = r.preferred_school_org_ids_json;
          if (!raw) return [];
          if (Array.isArray(raw)) return raw;
          return JSON.parse(raw);
        } catch {
          return [];
        }
      })();
      const parsedNotes = parseSchoolRequestNotes(r.notes);
      const primaryBlock = blockRows?.[0] || null;
      let schoolOrganizationId = null;
      if (String(r.request_kind || '') === 'schedule_adjustment') {
        schoolOrganizationId = await resolveSchoolOrganizationIdForScheduleAdjustment({
          agencyId,
          providerUserId: r.provider_id,
          dayOfWeek: parsedNotes.day || primaryBlock?.day_of_week || null,
          preferredSchoolOrgIds,
          schoolNameHint: parsedNotes.school || ''
        });
      }
      out.push({
        id: r.id,
        agencyId: r.agency_id,
        providerId: r.provider_id,
        providerName: `${r.provider_first_name || ''} ${r.provider_last_name || ''}`.trim(),
        preferredSchoolOrgIds,
        schoolOrganizationId,
        notes: r.notes || '',
        requestKind: r.request_kind || 'additional_hours',
        status: r.status,
        createdAt: r.created_at,
        blocks: (blockRows || []).map((b) => ({
          dayOfWeek: b.day_of_week,
          blockType: b.block_type,
          startTime: String(b.start_time || '').slice(0, 5),
          endTime: String(b.end_time || '').slice(0, 5)
        }))
      });
    }

    res.json(out);
  } catch (e) {
    next(e);
  }
};

function normalizeAnyDay(d) {
  // For legacy provider_school_assignments, we store day_of_week as string (Monday..Friday in older UI).
  return normalizeDayName(d);
}

export const assignSchoolFromRequest = async (req, res, next) => {
  let conn = null;
  try {
    const agencyId = await resolveAgencyId(req);
    if (!(await requireAgencyMembership(req, res, agencyId))) return;
    if (!canManageAvailability(req.user?.role)) return res.status(403).json({ error: { message: 'Access denied' } });

    const requestId = parseIntSafe(req.params.id);
    const schoolOrganizationId = parseIntSafe(req.body?.schoolOrganizationId);
    const dayOfWeek = normalizeAnyDay(req.body?.dayOfWeek);
    const startTime = normalizeTimeHHMM(req.body?.startTime) || null;
    const endTime = normalizeTimeHHMM(req.body?.endTime) || null;
    const slotsTotal = parseIntSafe(req.body?.slotsTotal) ?? 1;
    if (!requestId || !schoolOrganizationId || !dayOfWeek) {
      return res.status(400).json({ error: { message: 'requestId, schoolOrganizationId, and dayOfWeek are required' } });
    }
    if (!(Number.isFinite(slotsTotal) && slotsTotal >= 0)) {
      return res.status(400).json({ error: { message: 'slotsTotal must be a non-negative number' } });
    }

    // Ensure school is linked to agency (organization affiliation)
    const [aff] = await pool.execute(
      `SELECT id
       FROM organization_affiliations
       WHERE agency_id = ? AND organization_id = ? AND is_active = TRUE
       LIMIT 1`,
      [agencyId, schoolOrganizationId]
    );
    if (!aff?.[0] && req.user?.role !== 'super_admin') {
      return res.status(400).json({ error: { message: 'School is not linked to this agency' } });
    }

    const [reqRows] = await pool.execute(
      `SELECT *
       FROM provider_school_availability_requests
       WHERE id = ? AND agency_id = ?
       LIMIT 1`,
      [requestId, agencyId]
    );
    const reqRow = reqRows?.[0] || null;
    if (!reqRow) return res.status(404).json({ error: { message: 'Request not found' } });
    if (String(reqRow.status || '').toUpperCase() !== 'PENDING') {
      return res.status(409).json({ error: { message: 'Request is not pending' } });
    }
    if (String(reqRow.request_kind || 'additional_hours') === 'schedule_adjustment') {
      return res.status(400).json({
        error: {
          message:
            'Schedule adjustment requests cannot be assigned as new school days. Update the provider’s existing assignment in Organization slots instead.'
        }
      });
    }

    // Enforce chosen day/time overlaps a submitted block
    const [blockRows] = await pool.execute(
      `SELECT start_time, end_time
       FROM provider_school_availability_request_blocks
       WHERE request_id = ? AND day_of_week = ?
       LIMIT 50`,
      [requestId, dayOfWeek]
    );
    if (!blockRows?.length) return res.status(400).json({ error: { message: 'Selected day is not present in the submitted availability' } });
    if (startTime && endTime) {
      const okOverlap = blockRows.some((b) => {
        const s = String(b.start_time || '').slice(0, 8);
        const e = String(b.end_time || '').slice(0, 8);
        return !(endTime <= s || startTime >= e);
      });
      if (!okOverlap) return res.status(400).json({ error: { message: 'Selected time does not overlap the submitted availability' } });
    }

    const providerUserId = Number(reqRow.provider_id);

    conn = await pool.getConnection();
    await conn.beginTransaction();

    // Upsert into provider_school_assignments (legacy table)
    const [existing] = await conn.execute(
      `SELECT id, slots_total, slots_available
       FROM provider_school_assignments
       WHERE provider_user_id = ? AND school_organization_id = ? AND day_of_week = ?
       LIMIT 1`,
      [providerUserId, schoolOrganizationId, dayOfWeek]
    );

    let assignmentId = null;
    if (!existing?.[0]) {
      const [ins] = await conn.execute(
        `INSERT INTO provider_school_assignments
          (provider_user_id, school_organization_id, day_of_week, slots_total, slots_available, start_time, end_time, is_active)
         VALUES (?, ?, ?, ?, ?, ?, ?, TRUE)`,
        [providerUserId, schoolOrganizationId, dayOfWeek, slotsTotal, slotsTotal, startTime, endTime]
      );
      assignmentId = ins.insertId;
    } else {
      const oldTotal = parseInt(existing[0].slots_total ?? 0, 10);
      const oldAvail = parseInt(existing[0].slots_available ?? 0, 10);
      const used = Math.max(0, oldTotal - oldAvail);
      const nextSlotsAvailable = Math.max(0, slotsTotal - used);
      assignmentId = existing[0].id;
      await conn.execute(
        `UPDATE provider_school_assignments
         SET slots_total = ?, slots_available = ?, start_time = ?, end_time = ?, is_active = TRUE
         WHERE id = ?`,
        [slotsTotal, nextSlotsAvailable, startTime, endTime, assignmentId]
      );
    }

    // Keep School Portal weekday/provider rows in sync with provider work-hour config.
    await syncSchoolPortalDayProvider({
      executor: conn,
      schoolId: schoolOrganizationId,
      providerUserId,
      weekday: dayOfWeek,
      isActive: true,
      actorUserId: req.user?.id
    });
    enqueueD11ComplianceEnsure(providerUserId, {
      schoolOrganizationId,
      actorUserId: req.user?.id,
    });

    await conn.execute(
      `UPDATE provider_school_availability_requests
       SET status = 'ASSIGNED',
           resolved_school_organization_id = ?,
           resolved_provider_school_assignment_id = ?,
           resolved_at = NOW(),
           resolved_by_user_id = ?,
           updated_at = CURRENT_TIMESTAMP
       WHERE id = ?`,
      [schoolOrganizationId, assignmentId, req.user.id, requestId]
    );

    await conn.commit();

    try {
      await Notification.markAllAsResolvedForFilter(agencyId, {
        relatedEntityType: 'provider_school_availability_request',
        relatedEntityId: requestId
      });
    } catch { /* non-blocking */ }
    try {
      await Notification.create({
        type: 'school_availability_request_approved',
        severity: 'info',
        title: 'School day request approved',
        message: `Your school availability request was approved for ${dayOfWeek}.`,
        userId: providerUserId,
        agencyId,
        relatedEntityType: 'provider_school_availability_request',
        relatedEntityId: requestId,
        actorUserId: req.user.id
      });
    } catch { /* non-blocking */ }

    res.json({ ok: true, providerSchoolAssignmentId: assignmentId });
  } catch (e) {
    if (conn) {
      try { await conn.rollback(); } catch { /* ignore */ }
    }
    next(e);
  } finally {
    if (conn) conn.release();
  }
};

export const approveScheduleAdjustmentFromRequest = async (req, res, next) => {
  let conn = null;
  try {
    const agencyId = await resolveAgencyId(req);
    if (!(await requireAgencyMembership(req, res, agencyId))) return;
    if (!canManageAvailability(req.user?.role)) return res.status(403).json({ error: { message: 'Access denied' } });

    const requestId = parseIntSafe(req.params.id);
    if (!requestId) return res.status(400).json({ error: { message: 'Request ID is required' } });

    const [reqRows] = await pool.execute(
      `SELECT *
       FROM provider_school_availability_requests
       WHERE id = ? AND agency_id = ?
       LIMIT 1`,
      [requestId, agencyId]
    );
    const reqRow = reqRows?.[0] || null;
    if (!reqRow) return res.status(404).json({ error: { message: 'Request not found' } });
    if (String(reqRow.status || '').toUpperCase() !== 'PENDING') {
      return res.status(409).json({ error: { message: 'Request is not pending' } });
    }
    if (String(reqRow.request_kind || 'additional_hours') !== 'schedule_adjustment') {
      return res.status(400).json({
        error: { message: 'Only schedule adjustment requests can be approved with this action' }
      });
    }

    const parsedNotes = parseSchoolRequestNotes(reqRow.notes);
    if (!scheduleAdjustmentHasChanges(parsedNotes)) {
      return res.status(400).json({ error: { message: 'No schedule changes were detected on this request' } });
    }

    const [blockRows] = await pool.execute(
      `SELECT day_of_week, start_time, end_time
       FROM provider_school_availability_request_blocks
       WHERE request_id = ?
       LIMIT 10`,
      [requestId]
    );
    const block = blockRows?.[0] || null;
    const fromDay = normalizeAnyDay(parsedNotes.day || block?.day_of_week);
    const toDay = dayMoved(parsedNotes) ? normalizeAnyDay(parsedNotes.requestedDay) : null;
    const dayOfWeek = toDay || fromDay;
    if (!fromDay) {
      return res.status(400).json({ error: { message: 'Could not determine day of week for this adjustment' } });
    }
    if (toDay && !dayOfWeek) {
      return res.status(400).json({ error: { message: 'Could not determine the requested school day' } });
    }

    let schoolOrganizationId = await resolveSchoolOrganizationIdForScheduleAdjustment({
      agencyId,
      providerUserId: reqRow.provider_id,
      dayOfWeek: fromDay,
      preferredSchoolOrgIds: (() => {
        try {
          const raw = reqRow.preferred_school_org_ids_json;
          if (!raw) return [];
          if (Array.isArray(raw)) return raw;
          return JSON.parse(raw);
        } catch {
          return [];
        }
      })(),
      schoolNameHint: parsedNotes.school || '',
      explicitSchoolOrgId: req.body?.schoolOrganizationId
    });

    if (!schoolOrganizationId) {
      return res.status(400).json({ error: { message: 'Could not determine school for this adjustment' } });
    }

    const [aff] = await pool.execute(
      `SELECT id
       FROM organization_affiliations
       WHERE agency_id = ? AND organization_id = ? AND is_active = TRUE
       LIMIT 1`,
      [agencyId, schoolOrganizationId]
    );
    if (!aff?.[0] && req.user?.role !== 'super_admin') {
      return res.status(400).json({ error: { message: 'School is not linked to this agency' } });
    }

    const providerUserId = Number(reqRow.provider_id);
    const lookupDay = fromDay;
    const [existing] = await pool.execute(
      `SELECT id, slots_total, slots_available, start_time, end_time
       FROM provider_school_assignments
       WHERE provider_user_id = ? AND school_organization_id = ? AND day_of_week = ?
       LIMIT 1`,
      [providerUserId, schoolOrganizationId, lookupDay]
    );
    if (!existing?.[0]) {
      return res.status(400).json({
        error: {
          message: `No existing school assignment found for ${lookupDay}. Create the assignment in Provider Management first.`
        }
      });
    }

    const wantHoursChange = hoursChanged(parsedNotes);
    const wantSlotsChange = slotsChanged(parsedNotes);

    let nextStart = existing[0].start_time;
    let nextEnd = existing[0].end_time;
    if (wantHoursChange) {
      const blockStart = block?.start_time ? normalizeTimeHHMM(String(block.start_time).slice(0, 5)) : null;
      const blockEnd = block?.end_time ? normalizeTimeHHMM(String(block.end_time).slice(0, 5)) : null;
      if (blockStart && blockEnd) {
        nextStart = blockStart;
        nextEnd = blockEnd;
      } else {
        const { startTime, endTime } = parseHoursRangeToTimes(parsedNotes.requestedHours);
        if (startTime && endTime) {
          nextStart = startTime;
          nextEnd = endTime;
        } else {
          return res.status(400).json({ error: { message: 'Could not parse requested hours for this adjustment' } });
        }
      }
    }

    let nextSlotsTotal = parseInt(existing[0].slots_total ?? 0, 10);
    if (wantSlotsChange) {
      const requested = extractSlotTotal(parsedNotes.requestedSlots);
      if (requested == null) {
        return res.status(400).json({ error: { message: 'Could not parse requested slot count for this adjustment' } });
      }
      nextSlotsTotal = requested;
    }

    const oldTotal = parseInt(existing[0].slots_total ?? 0, 10);
    const oldAvail = parseInt(existing[0].slots_available ?? 0, 10);
    const used = Math.max(0, oldTotal - oldAvail);
    const nextSlotsAvailable = Math.max(0, nextSlotsTotal - used);
    let assignmentId = existing[0].id;
    let unassignedClientIds = [];

    conn = await pool.getConnection();
    await conn.beginTransaction();

    if (toDay) {
      const moved = await applyProviderSchoolDayMove(conn, {
        schoolId: schoolOrganizationId,
        providerUserId,
        fromDay,
        toDay,
        slotsTotal: nextSlotsTotal,
        startTime: nextStart,
        endTime: nextEnd,
        actorUserId: req.user?.id
      });
      if (!moved.ok) {
        await conn.rollback();
        return res.status(400).json({ error: { message: moved.message || 'Could not move school day' } });
      }
      assignmentId = moved.assignmentId;
      unassignedClientIds = moved.unassignedClientIds || [];
    } else if (wantSlotsChange && nextSlotsTotal === 0) {
      const vacated = await vacateProviderSchoolDay(conn, {
        schoolId: schoolOrganizationId,
        providerUserId,
        weekday: fromDay,
        actorUserId: req.user?.id
      });
      if (!vacated.ok) {
        await conn.rollback();
        return res.status(400).json({ error: { message: vacated.message || 'Could not vacate school day' } });
      }
      unassignedClientIds = vacated.unassignedClientIds || [];
    } else {
      await conn.execute(
        `UPDATE provider_school_assignments
         SET slots_total = ?, slots_available = ?, start_time = ?, end_time = ?, is_active = TRUE
         WHERE id = ?`,
        [nextSlotsTotal, nextSlotsAvailable, nextStart, nextEnd, assignmentId]
      );

      await syncSchoolPortalDayProvider({
        executor: conn,
        schoolId: schoolOrganizationId,
        providerUserId,
        weekday: dayOfWeek,
        isActive: true,
        actorUserId: req.user?.id
      });
    }

    enqueueD11ComplianceEnsure(providerUserId, {
      schoolOrganizationId,
      actorUserId: req.user?.id,
    });

    await conn.execute(
      `UPDATE provider_school_availability_requests
       SET status = 'ASSIGNED',
           resolved_school_organization_id = ?,
           resolved_provider_school_assignment_id = ?,
           resolved_at = NOW(),
           resolved_by_user_id = ?,
           updated_at = CURRENT_TIMESTAMP
       WHERE id = ?`,
      [schoolOrganizationId, assignmentId, req.user.id, requestId]
    );

    await conn.commit();

    if (unassignedClientIds.length) {
      await demoteUnassignedClientsAfterDayMove({
        clientIds: unassignedClientIds,
        actorUserId: req.user?.id
      });
    }

    try {
      await Notification.markAllAsResolvedForFilter(agencyId, {
        relatedEntityType: 'provider_school_availability_request',
        relatedEntityId: requestId
      });
    } catch { /* non-blocking */ }
    try {
      const moveMsg = toDay
        ? `Your school day was moved from ${fromDay} to ${toDay}. Clients on ${fromDay} were unassigned and need a day on ${toDay}.`
        : wantSlotsChange && nextSlotsTotal === 0
          ? `Your schedule on ${fromDay} was removed. Clients on that day were unassigned and need a new day assignment.`
          : `Your schedule adjustment for ${dayOfWeek} was approved.`;
      await Notification.create({
        type: 'school_availability_request_approved',
        severity: 'info',
        title: toDay ? 'School day change approved' : wantSlotsChange && nextSlotsTotal === 0 ? 'School day removed' : 'Schedule adjustment approved',
        message: moveMsg,
        userId: providerUserId,
        agencyId,
        relatedEntityType: 'provider_school_availability_request',
        relatedEntityId: requestId,
        actorUserId: req.user.id
      });
    } catch { /* non-blocking */ }

    res.json({
      ok: true,
      providerSchoolAssignmentId: assignmentId,
      dayMoved: !!toDay,
      dayVacated: !toDay && wantSlotsChange && nextSlotsTotal === 0,
      fromDay: toDay || (wantSlotsChange && nextSlotsTotal === 0 ? fromDay : null),
      toDay: toDay || null,
      unassignedClientCount: unassignedClientIds.length
    });
  } catch (e) {
    if (conn) {
      try { await conn.rollback(); } catch { /* ignore */ }
    }
    next(e);
  } finally {
    if (conn) conn.release();
  }
};

function normalizeSkillKey(raw) {
  const s = String(raw || '').trim().toLowerCase();
  if (!s) return null;
  const cleaned = s.replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 64);
  return cleaned || null;
}

export const listAvailableSkills = async (req, res, next) => {
  try {
    const agencyId = await resolveAgencyId(req);
    if (!(await requireAgencyMembership(req, res, agencyId))) return;
    if (!canManageAvailability(req.user?.role)) return res.status(403).json({ error: { message: 'Access denied' } });

    const [rows] = await pool.execute(
      `SELECT *
       FROM agency_available_skills
       WHERE agency_id = ?
       ORDER BY is_active DESC, skill_label ASC`,
      [agencyId]
    );
    res.json(rows || []);
  } catch (e) {
    next(e);
  }
};

export const upsertAvailableSkill = async (req, res, next) => {
  try {
    const agencyId = await resolveAgencyId(req);
    if (!(await requireAgencyMembership(req, res, agencyId))) return;
    if (!canManageAvailability(req.user?.role)) return res.status(403).json({ error: { message: 'Access denied' } });

    const label = String(req.body?.skillLabel || '').trim().slice(0, 128);
    if (!label) return res.status(400).json({ error: { message: 'skillLabel is required' } });

    const key = normalizeSkillKey(req.body?.skillKey || label);
    if (!key) return res.status(400).json({ error: { message: 'Invalid skillKey' } });

    await pool.execute(
      `INSERT INTO agency_available_skills (agency_id, skill_key, skill_label, is_active)
       VALUES (?, ?, ?, TRUE)
       ON DUPLICATE KEY UPDATE skill_label = VALUES(skill_label), is_active = TRUE, updated_at = CURRENT_TIMESTAMP`,
      [agencyId, key, label]
    );
    const [rows] = await pool.execute(
      `SELECT *
       FROM agency_available_skills
       WHERE agency_id = ? AND skill_key = ?
       LIMIT 1`,
      [agencyId, key]
    );
    res.json(rows?.[0] || null);
  } catch (e) {
    next(e);
  }
};

export const deactivateAvailableSkill = async (req, res, next) => {
  try {
    const agencyId = await resolveAgencyId(req);
    if (!(await requireAgencyMembership(req, res, agencyId))) return;
    if (!canManageAvailability(req.user?.role)) return res.status(403).json({ error: { message: 'Access denied' } });

    const skillId = parseIntSafe(req.params.skillId);
    if (!skillId) return res.status(400).json({ error: { message: 'Invalid skillId' } });
    await pool.execute(
      `UPDATE agency_available_skills
       SET is_active = FALSE, updated_at = CURRENT_TIMESTAMP
       WHERE id = ? AND agency_id = ?`,
      [skillId, agencyId]
    );
    res.json({ ok: true });
  } catch (e) {
    next(e);
  }
};

export const setProviderSkills = async (req, res, next) => {
  let conn = null;
  try {
    const agencyId = await resolveAgencyId(req);
    if (!(await requireAgencyMembership(req, res, agencyId))) return;
    if (!canManageAvailability(req.user?.role)) return res.status(403).json({ error: { message: 'Access denied' } });

    const providerId = parseIntSafe(req.params.providerId);
    if (!providerId) return res.status(400).json({ error: { message: 'Invalid providerId' } });
    const skillIds = Array.isArray(req.body?.skillIds) ? req.body.skillIds : [];
    const ids = skillIds.map((n) => parseIntSafe(n)).filter((n) => Number.isInteger(n) && n > 0);

    if (ids.length > 0) {
      const placeholders = ids.map(() => '?').join(',');
      const [rows] = await pool.execute(
        `SELECT id FROM agency_available_skills WHERE agency_id = ? AND id IN (${placeholders})`,
        [agencyId, ...ids]
      );
      const allowed = new Set((rows || []).map((r) => Number(r.id)));
      const bad = ids.filter((id) => !allowed.has(Number(id)));
      if (bad.length) return res.status(400).json({ error: { message: 'One or more skills are not valid for this agency' } });
    }

    conn = await pool.getConnection();
    await conn.beginTransaction();
    await conn.execute(
      `DELETE FROM provider_available_skills WHERE agency_id = ? AND provider_id = ?`,
      [agencyId, providerId]
    );
    for (const sid of ids) {
      await conn.execute(
        `INSERT INTO provider_available_skills (agency_id, provider_id, skill_id)
         VALUES (?, ?, ?)`,
        [agencyId, providerId, sid]
      );
    }
    await conn.commit();
    res.json({ ok: true, providerId, agencyId, skillIds: ids });
  } catch (e) {
    if (conn) {
      try { await conn.rollback(); } catch { /* ignore */ }
    }
    next(e);
  } finally {
    if (conn) conn.release();
  }
};

export const listProvidersForAvailability = async (req, res, next) => {
  try {
    const agencyId = await resolveAgencyId(req);
    if (!(await requireAgencyMembership(req, res, agencyId))) return;
    const role = String(req.user?.role || '').toLowerCase();
    const isSupervisor = role === 'supervisor';
    const intakeLab = String(req.query.intakeLab || 'false').toLowerCase() === 'true';
    const scope = String(req.query.scope || '').toLowerCase();
    const intakeScope = intakeLab || scope === 'intake';
    if (!canManageAvailability(role) && !isSupervisor) {
      return res.status(403).json({ error: { message: 'Access denied' } });
    }

    let rows;
    if (intakeScope) {
      const [clientFacingRows] = await pool.execute(
        `SELECT DISTINCT u.id, u.first_name, u.last_name, u.role
         FROM users u
         JOIN user_agencies ua ON ua.user_id = u.id
         WHERE ua.agency_id = ?
           AND (u.is_active IS NULL OR u.is_active = TRUE)
           AND (u.is_archived IS NULL OR u.is_archived = FALSE)
           AND (u.status IS NULL OR UPPER(u.status) NOT IN ('ARCHIVED','PROSPECTIVE','INACTIVE_EMPLOYEE','TERMINATED_PENDING'))
           AND (
             u.role IN ('provider', 'supervisor', 'clinical_practice_assistant', 'admin', 'super_admin', 'staff', 'support')
             OR u.has_provider_access = TRUE
           )
           AND LOWER(COALESCE(u.role, '')) NOT IN ('guardian', 'school_support')
         ORDER BY u.last_name ASC, u.first_name ASC`,
        [agencyId]
      );
      rows = clientFacingRows;
    } else if (isSupervisor) {
      const [superviseeRows] = await pool.execute(
        `SELECT DISTINCT u.id, u.first_name, u.last_name, u.role
         FROM supervisor_assignments sa
         JOIN users u ON u.id = sa.supervisee_id
         WHERE sa.agency_id = ?
           AND sa.supervisor_id = ?
           AND (u.role IN ('provider') OR u.has_provider_access = TRUE)
           AND (u.is_active IS NULL OR u.is_active = TRUE)
           AND (u.is_archived IS NULL OR u.is_archived = FALSE)
           AND (u.status IS NULL OR UPPER(u.status) NOT IN ('ARCHIVED','PROSPECTIVE','INACTIVE_EMPLOYEE','TERMINATED_PENDING'))
         ORDER BY u.last_name ASC, u.first_name ASC`,
        [agencyId, req.user.id]
      );
      rows = superviseeRows;
    } else {
      const [providerRows] = await pool.execute(
        `SELECT DISTINCT u.id, u.first_name, u.last_name, u.role
         FROM users u
         JOIN user_agencies ua ON ua.user_id = u.id
         WHERE ua.agency_id = ?
           AND (u.role IN ('provider') OR u.has_provider_access = TRUE)
           AND (u.is_active IS NULL OR u.is_active = TRUE)
           AND (u.is_archived IS NULL OR u.is_archived = FALSE)
           AND (u.status IS NULL OR UPPER(u.status) NOT IN ('ARCHIVED','PROSPECTIVE','INACTIVE_EMPLOYEE','TERMINATED_PENDING'))
         ORDER BY u.last_name ASC, u.first_name ASC`,
        [agencyId]
      );
      rows = providerRows;
    }
    res.json(req.query.includePreferences==='true'?await enrichAvailabilityRoster(rows||[],agencyId):rows||[]);
  } catch (e) {
    next(e);
  }
};

export const listIntakeAvailabilityCards = async (req, res, next) => {
  try {
    const serviceType = String(req.query.serviceType || 'counseling').toLowerCase();
    if (!['tutoring','counseling'].includes(serviceType)) return res.status(400).json({error:{message:'Choose Tutoring or Counseling.'}});
    const requestedAgencyIds = String(req.query.agencyIds || '')
      .split(',')
      .map((v) => parseIntSafe(v))
      .filter((n) => Number.isInteger(n) && n > 0);
    const resolvedAgencyId = await resolveAgencyId(req);
    const agencyIds = requestedAgencyIds.length
      ? Array.from(new Set(requestedAgencyIds))
      : (resolvedAgencyId ? [Number(resolvedAgencyId)] : []);
    if (!agencyIds.length) {
      return res.status(400).json({ error: { message: 'agencyId or agencyIds is required' } });
    }

    for (const aid of agencyIds) {
      // eslint-disable-next-line no-await-in-loop
      if (!(await requireAgencyMembership(req, res, aid))) return;
    }
    const role = String(req.user?.role || '').toLowerCase();
    const isSupervisor = role === 'supervisor';
    if (!canManageAvailability(role) && !isSupervisor) {
      return res.status(403).json({ error: { message: 'Access denied' } });
    }

    const weekStartYmd = String(req.query.weekStart || new Date().toISOString().slice(0, 10)).slice(0, 10);

    // Performance: materialize office_events once per request (not per provider).
    // ProviderAvailabilityService can also materialize, but that is too expensive in aggregate.
    try {
      const agencyIdSet = new Set(agencyIds.map((n) => Number(n)).filter((n) => Number.isInteger(n) && n > 0));
      const monday = startOfWeekMonday(weekStartYmd);
      const anchor = toYmd(monday);
      const windowStart = `${anchor} 00:00:00`;
      const windowEnd = `${toYmd(addDays(monday, 7))} 00:00:00`;
      for (const aid of Array.from(agencyIdSet.values())) {
        // eslint-disable-next-line no-await-in-loop
        const [officeRows] = await pool.execute(
          `SELECT DISTINCT ola.office_location_id
           FROM office_location_agencies ola
           JOIN office_locations ol ON ol.id = ola.office_location_id
           WHERE ola.agency_id = ?
             AND ol.is_active = TRUE`,
          [Number(aid)]
        );
        const officeIds = (officeRows || [])
          .map((r) => Number(r.office_location_id))
          .filter((n) => Number.isInteger(n) && n > 0);
        for (const officeLocationId of officeIds) {
          // Skip materialization if the week already has any office_events rows.
          // eslint-disable-next-line no-await-in-loop
          const [existing] = await pool.execute(
            `SELECT 1
             FROM office_events
             WHERE office_location_id = ?
               AND start_at >= ?
               AND start_at < ?
             LIMIT 1`,
            [Number(officeLocationId), windowStart, windowEnd]
          );
          if (existing?.[0]) continue;
          // eslint-disable-next-line no-await-in-loop
          await OfficeScheduleMaterializer.materializeWeek({
            officeLocationId,
            weekStartRaw: anchor,
            createdByUserId: req.user?.id || null
          });
        }
      }
    } catch (e) {
      // Best-effort only; materialization is an optimization.
      if (e?.code !== 'ER_NO_SUCH_TABLE') {
        // ignore
      }
    }

    const providerById = new Map();
    const pairs = [];

    // Best-effort: include provider profile photos when the column exists.
    let hasProfilePhotoPath = false;
    try {
      const [cols] = await pool.execute(
        "SELECT COLUMN_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users' AND COLUMN_NAME = 'profile_photo_path' LIMIT 1"
      );
      hasProfilePhotoPath = (cols || []).length > 0;
    } catch {
      hasProfilePhotoPath = false;
    }

    const photoSelect = hasProfilePhotoPath ? ', u.profile_photo_path' : '';
    for (const aid of agencyIds) {
      // eslint-disable-next-line no-await-in-loop
      const [providerRows] = await pool.execute(
        `SELECT DISTINCT u.id, u.first_name, u.last_name, u.role${photoSelect}
         FROM users u
         JOIN user_agencies ua ON ua.user_id = u.id
         WHERE ua.agency_id = ?
           AND (u.is_active IS NULL OR u.is_active = TRUE)
           AND (u.is_archived IS NULL OR u.is_archived = FALSE)
           AND (u.status IS NULL OR UPPER(u.status) NOT IN ('ARCHIVED','PROSPECTIVE','INACTIVE_EMPLOYEE','TERMINATED_PENDING'))
           AND (
             u.role IN ('provider', 'supervisor', 'clinical_practice_assistant', 'admin', 'super_admin', 'staff', 'support')
             OR u.has_provider_access = TRUE
           )
           AND LOWER(COALESCE(u.role, '')) NOT IN ('guardian', 'school_support')
         ORDER BY u.last_name ASC, u.first_name ASC`,
        [aid]
      );
      for (const r of providerRows || []) {
        const pid = Number(r.id || 0);
        if (!pid) continue;
        if (!providerById.has(pid)) {
          providerById.set(pid, {
            providerId: pid,
            firstName: String(r.first_name || '').trim(),
            lastName: String(r.last_name || '').trim(),
            profilePhotoUrl: hasProfilePhotoPath ? publicUploadsUrlFromStoredPath(r.profile_photo_path) : null
          });
        }
        pairs.push({ agencyId: aid, providerId: pid });
      }
    }

    const aggregate = new Map();
    const seenInPerson = new Map();
    const seenVirtual = new Map();
    const pairQueue = [...pairs];
    const concurrency = 8;
    const workers = Array.from({ length: concurrency }).map(async () => {
      while (pairQueue.length) {
        const pair = pairQueue.shift();
        if (!pair) break;
        try {
          if (serviceType === 'tutoring') {
            const offered = await readProviderServices(pair.providerId,pair.agencyId);
            if (!canProvideTutoring(offered.careEligibility) || !offered.services.some(service=>service.serviceType==='tutoring'&&service.offered)) continue;
          }
          // eslint-disable-next-line no-await-in-loop
          const avail = await ProviderAvailabilityService.computeWeekAvailability({
            agencyId: Number(pair.agencyId),
            providerId: Number(pair.providerId),
            weekStartYmd,
            includeGoogleBusy: false,
            includeExternalBusy: false,
            externalCalendarIds: [],
            slotMinutes: 60,
            intakeOnly: serviceType !== 'tutoring',
            serviceType,
            materializeOfficeEvents: false
          });
          const inPersonSlots = Array.isArray(avail?.inPersonSlots) ? avail.inPersonSlots : [];
          const virtualSlots = Array.isArray(avail?.virtualSlots) ? avail.virtualSlots : [];
          if (!inPersonSlots.length && !virtualSlots.length) continue;

          if (!aggregate.has(pair.providerId)) {
            const base = providerById.get(pair.providerId);
            aggregate.set(pair.providerId, {
              providerId: Number(pair.providerId),
              firstName: String(base?.firstName || '').trim(),
              lastName: String(base?.lastName || '').trim(),
              profilePhotoUrl: base?.profilePhotoUrl || null,
              inPersonSlots: [],
              virtualSlots: [],
              agencyIds: []
            });
          }
          const rec = aggregate.get(pair.providerId);
          if (!rec.agencyIds.includes(Number(pair.agencyId))) rec.agencyIds.push(Number(pair.agencyId));

          if (!seenInPerson.has(pair.providerId)) seenInPerson.set(pair.providerId, new Set());
          if (!seenVirtual.has(pair.providerId)) seenVirtual.set(pair.providerId, new Set());
          const inPersonSet = seenInPerson.get(pair.providerId);
          const virtualSet = seenVirtual.get(pair.providerId);

          for (const s of inPersonSlots) {
            const k = `${String(s?.startAt || '')}|${String(s?.endAt || '')}|${String(s?.buildingId || '')}|${String(s?.roomId || '')}`;
            if (inPersonSet.has(k)) continue;
            inPersonSet.add(k);
            rec.inPersonSlots.push(s);
          }
          for (const s of virtualSlots) {
            const k = `${String(s?.startAt || '')}|${String(s?.endAt || '')}|${String(s?.buildingId || '')}|${String(s?.roomId || '')}`;
            if (virtualSet.has(k)) continue;
            virtualSet.add(k);
            rec.virtualSlots.push(s);
          }
        } catch {
          // skip provider-level failures for this aggregate response
        }
      }
    });
    await Promise.all(workers);

    const out = Array.from(aggregate.values());
    out.sort((a, b) => `${a.lastName}, ${a.firstName}`.localeCompare(`${b.lastName}, ${b.firstName}`));
    res.json({
      ok: true,
      agencyId: agencyIds.length === 1 ? Number(agencyIds[0]) : null,
      agencyIds,
      weekStart: weekStartYmd,
      providers: out
    });
  } catch (e) {
    next(e);
  }
};

export const providerAvailabilityDashboard = async (req, res, next) => {
  try {
    const agencyId = await resolveAgencyId(req);
    if (!(await requireAgencyMembership(req, res, agencyId))) return;
    if (!canViewAvailabilityDashboard(req.user?.role)) return res.status(403).json({ error: { message: 'Access denied' } });

    const providerId = req.query.providerId ? parseIntSafe(req.query.providerId) : null;
    const schoolOrganizationId = req.query.schoolOrganizationId ? parseIntSafe(req.query.schoolOrganizationId) : null;
    const officeLocationId = req.query.officeLocationId ? parseIntSafe(req.query.officeLocationId) : null;
    const dayOfWeek = req.query.dayOfWeek ? normalizeDayName(req.query.dayOfWeek) : null; // Monday..Sunday
    const weekday =
      req.query.weekday !== undefined && req.query.weekday !== null && req.query.weekday !== ''
        ? parseIntSafe(req.query.weekday)
        : null; // 0..6
    const hour =
      req.query.hour !== undefined && req.query.hour !== null && req.query.hour !== ''
        ? parseIntSafe(req.query.hour)
        : null; // 0..23
    const includeInactive = String(req.query.includeInactive || 'false').toLowerCase() === 'true';
    // Staff/admin standing holds (e.g. Super Admin test assigns) are hidden by default.
    const includeStaffHolds = String(req.query.includeStaffHolds || 'false').toLowerCase() === 'true';

    // Providers list (for filter dropdowns)
    const [providers] = await pool.execute(
      `SELECT DISTINCT u.id, u.first_name, u.last_name, u.email
       FROM users u
       JOIN user_agencies ua ON ua.user_id = u.id AND ua.agency_id = ?
       WHERE (u.role IN ('provider') OR u.has_provider_access = TRUE)
         AND (u.is_archived IS NULL OR u.is_archived = FALSE)
         AND (u.is_active IS NULL OR u.is_active = TRUE)
         AND (u.status IS NULL OR UPPER(u.status) NOT IN ('ARCHIVED','PROSPECTIVE','INACTIVE_EMPLOYEE','TERMINATED_PENDING'))
       ORDER BY u.last_name ASC, u.first_name ASC, u.id ASC`,
      [agencyId]
    );

    // Affiliated orgs (schools/programs/learning), for school filter dropdown.
    const [organizations] = await pool.execute(
      `SELECT a.id, a.name, a.organization_type, a.logo_url
       FROM agencies a
       JOIN organization_affiliations oa ON oa.organization_id = a.id
       WHERE oa.agency_id = ? AND oa.is_active = TRUE
       ORDER BY a.name ASC`,
      [agencyId]
    );

    // Offices accessible by this agency (multi-agency join table).
    const [offices] = await pool.execute(
      `SELECT ol.id, ol.name, ol.timezone, ol.is_active
       FROM office_locations ol
       JOIN office_location_agencies ola ON ola.office_location_id = ol.id
       WHERE ola.agency_id = ?
       ORDER BY ol.name ASC`,
      [agencyId]
    );

    // ---- School slots/assignments
    const schoolWhere = ['oa.agency_id = ?', includeInactive ? '1=1' : 'psa.is_active = TRUE'];
    const schoolParams = [agencyId];
    if (providerId) {
      schoolWhere.push('psa.provider_user_id = ?');
      schoolParams.push(providerId);
    }
    if (schoolOrganizationId) {
      schoolWhere.push('psa.school_organization_id = ?');
      schoolParams.push(schoolOrganizationId);
    }
    if (dayOfWeek) {
      schoolWhere.push('psa.day_of_week = ?');
      schoolParams.push(dayOfWeek);
    }

    const [schoolRows] = await pool.execute(
      `SELECT
         psa.id,
         psa.provider_user_id,
         u.first_name AS provider_first_name,
         u.last_name AS provider_last_name,
         psa.school_organization_id,
         s.name AS school_name,
         s.organization_type AS school_organization_type,
         s.logo_url AS school_logo_url,
         psa.day_of_week,
         psa.start_time,
         psa.end_time,
         psa.slots_total,
         psa.slots_available,
         psa.is_active,
         psa.accepting_new_clients_override
       FROM provider_school_assignments psa
       JOIN agencies s ON s.id = psa.school_organization_id
       JOIN users u ON u.id = psa.provider_user_id
       JOIN user_agencies ua ON ua.user_id = psa.provider_user_id AND ua.agency_id = ? AND COALESCE(ua.is_active, 1) = 1
       JOIN organization_affiliations oa ON oa.organization_id = psa.school_organization_id AND oa.is_active = TRUE
       WHERE ${schoolWhere.join(' AND ')}
         AND (u.is_archived IS NULL OR u.is_archived = FALSE)
         AND (u.is_active IS NULL OR u.is_active = TRUE)
         AND (u.status IS NULL OR UPPER(u.status) NOT IN ('ARCHIVED','PROSPECTIVE','INACTIVE_EMPLOYEE','TERMINATED_PENDING'))
       ORDER BY s.name ASC,
                FIELD(psa.day_of_week,'Monday','Tuesday','Wednesday','Thursday','Friday','Saturday','Sunday') ASC,
                u.last_name ASC, u.first_name ASC`,
      [agencyId, ...schoolParams]
    );

    const schoolSlots = (schoolRows || []).map((r) => ({
      id: r.id,
      schoolOrganizationId: r.school_organization_id,
      schoolName: r.school_name || '',
      schoolOrganizationType: String(r.school_organization_type || 'school').toLowerCase(),
      schoolLogoUrl: r.school_logo_url ? String(r.school_logo_url).trim() : '',
      providerId: r.provider_user_id,
      providerName: `${r.provider_first_name || ''} ${r.provider_last_name || ''}`.trim(),
      dayOfWeek: r.day_of_week,
      startTime: r.start_time ? String(r.start_time).slice(0, 5) : '',
      endTime: r.end_time ? String(r.end_time).slice(0, 5) : '',
      slotsTotal: Number(r.slots_total || 0),
      slotsAvailable: Number(r.slots_available || 0),
      isActive: !!r.is_active,
      acceptingNewClientsOverride: r.accepting_new_clients_override === null ? null : !!r.accepting_new_clients_override
    }));

    // ---- Office standing assignments (repeating office availability)
    // Hold type (availability_mode) is NOT booking status. Booking comes from
    // office_booking_plans + future ASSIGNED_BOOKED events.
    const officeWhere = ['ola.agency_id = ?', includeInactive ? '1=1' : 'osa.is_active = TRUE'];
    const officeParams = [agencyId];
    if (providerId) {
      officeWhere.push('osa.provider_id = ?');
      officeParams.push(providerId);
    }
    if (officeLocationId) {
      officeWhere.push('osa.office_location_id = ?');
      officeParams.push(officeLocationId);
    }
    const effectiveWeekday = Number.isInteger(weekday) ? weekday : (dayOfWeek ? weekdayIntFromDayName(dayOfWeek) : null);
    if (Number.isInteger(effectiveWeekday)) {
      officeWhere.push('osa.weekday = ?');
      officeParams.push(effectiveWeekday);
    }
    if (Number.isInteger(hour)) {
      officeWhere.push('osa.hour = ?');
      officeParams.push(hour);
    }
    if (!includeStaffHolds) {
      officeWhere.push(
        `(LOWER(COALESCE(u.role, '')) IN ('provider', 'provider_plus') OR u.has_provider_access = TRUE)`
      );
    }

    const [officeRows] = await pool.execute(
      `SELECT
         osa.id,
         osa.office_location_id,
         ol.name AS office_name,
         ol.timezone AS office_timezone,
         osa.room_id,
         r.name AS room_name,
         r.room_number AS room_number,
         r.label AS room_label,
         osa.provider_id,
         u.first_name AS provider_first_name,
         u.last_name AS provider_last_name,
         u.role AS provider_role,
         osa.weekday,
         osa.hour,
         osa.assigned_frequency,
         osa.availability_mode,
         osa.temporary_until_date,
         osa.available_since_date,
         osa.is_active,
         bp.id AS booking_plan_id,
         bp.booked_frequency,
         (
           SELECT COUNT(*)
           FROM office_events e
           WHERE e.standing_assignment_id = osa.id
             AND e.start_at >= NOW()
             AND UPPER(COALESCE(e.slot_state, '')) = 'ASSIGNED_BOOKED'
             AND (e.status IS NULL OR UPPER(e.status) <> 'CANCELLED')
         ) AS future_booked_event_count
       FROM office_standing_assignments osa
       JOIN office_locations ol ON ol.id = osa.office_location_id
       JOIN office_location_agencies ola ON ola.office_location_id = ol.id
       JOIN office_rooms r ON r.id = osa.room_id
       JOIN users u ON u.id = osa.provider_id
       JOIN user_agencies ua ON ua.user_id = osa.provider_id AND ua.agency_id = ?
       LEFT JOIN office_booking_plans bp
         ON bp.standing_assignment_id = osa.id AND bp.is_active = TRUE
       WHERE ${officeWhere.join(' AND ')}
         AND (u.is_archived IS NULL OR u.is_archived = FALSE)
         AND (u.is_active IS NULL OR u.is_active = TRUE)
         AND (u.status IS NULL OR UPPER(u.status) NOT IN ('ARCHIVED','PROSPECTIVE','INACTIVE_EMPLOYEE','TERMINATED_PENDING'))
       ORDER BY ol.name ASC, u.last_name ASC, u.first_name ASC, osa.weekday ASC, osa.hour ASC`,
      [agencyId, ...officeParams]
    );

    const officeAvailability = (officeRows || []).map((r) => {
      const dayName = dayNameFromWeekdayInt(r.weekday) || '';
      const h = Number(r.hour);
      const hh = Number.isInteger(h) ? String(h).padStart(2, '0') : '';
      const startTime = hh ? `${hh}:00` : '';
      const endTime = hh ? `${String((h + 1) % 24).padStart(2, '0')}:00` : '';
      const roomLabel = String(r.room_label || '').trim() || String(r.room_number || '').trim() || String(r.room_name || '').trim();
      const mode = String(r.availability_mode || 'AVAILABLE').toUpperCase();
      const holdTypeLabel = mode === 'TEMPORARY' ? 'Temporary' : 'Standing';
      const futureBooked = Number(r.future_booked_event_count || 0);
      const hasPlan = !!r.booking_plan_id;
      const isBooked = hasPlan || futureBooked > 0;
      let bookingLabel = 'Not booked';
      if (isBooked) {
        const freq = String(r.booked_frequency || r.assigned_frequency || '').toUpperCase();
        bookingLabel = futureBooked > 0
          ? `Booked (${futureBooked} upcoming)`
          : (freq ? `Booked (${freq.toLowerCase()})` : 'Booked');
      }
      return {
        id: r.id,
        officeLocationId: r.office_location_id,
        officeName: r.office_name || '',
        officeTimezone: r.office_timezone || '',
        roomId: r.room_id,
        roomLabel,
        providerId: r.provider_id,
        providerName: `${r.provider_first_name || ''} ${r.provider_last_name || ''}`.trim(),
        providerRole: r.provider_role || null,
        weekday: Number(r.weekday),
        dayOfWeek: dayName,
        hour: Number(r.hour),
        startTime,
        endTime,
        assignedFrequency: r.assigned_frequency,
        availabilityMode: r.availability_mode,
        holdType: holdTypeLabel,
        holdTypeKey: mode === 'TEMPORARY' ? 'TEMPORARY' : 'STANDING',
        temporaryUntilDate: r.temporary_until_date ? String(r.temporary_until_date).slice(0, 10) : null,
        availableSinceDate: r.available_since_date ? String(r.available_since_date).slice(0, 10) : null,
        isActive: !!r.is_active,
        hasBookingPlan: hasPlan,
        bookedFrequency: r.booked_frequency || null,
        futureBookedEventCount: futureBooked,
        isBooked,
        bookingLabel
      };
    });

    // ---- Virtual working hours templates
    const virtualWhere = ['v.agency_id = ?'];
    const virtualParams = [agencyId];
    if (providerId) {
      virtualWhere.push('v.provider_id = ?');
      virtualParams.push(providerId);
    }
    if (dayOfWeek) {
      virtualWhere.push('v.day_of_week = ?');
      virtualParams.push(dayOfWeek);
    }

    let virtualRows = [];
    try {
      const [rows] = await pool.execute(
        `SELECT
           v.provider_id,
           u.first_name AS provider_first_name,
           u.last_name AS provider_last_name,
           v.day_of_week,
           v.start_time,
           v.end_time,
           v.session_type, v.service_type,
           v.frequency
         FROM provider_virtual_working_hours v
         JOIN users u ON u.id = v.provider_id
         JOIN user_agencies ua ON ua.user_id = v.provider_id AND ua.agency_id = ?
         WHERE ${virtualWhere.join(' AND ')}
           AND (u.is_archived IS NULL OR u.is_archived = FALSE)
           AND (u.is_active IS NULL OR u.is_active = TRUE)
           AND (u.status IS NULL OR UPPER(u.status) NOT IN ('ARCHIVED','PROSPECTIVE','INACTIVE_EMPLOYEE','TERMINATED_PENDING'))
         ORDER BY u.last_name ASC, u.first_name ASC,
                  FIELD(v.day_of_week,'Monday','Tuesday','Wednesday','Thursday','Friday','Saturday','Sunday'),
                  v.start_time ASC`,
        [agencyId, ...virtualParams]
      );
      virtualRows = rows || [];
    } catch (e) {
      if (e?.code === 'ER_NO_SUCH_TABLE') virtualRows = [];
      else throw e;
    }

    const virtualWorkingHours = (virtualRows || []).map((r) => ({
      providerId: r.provider_id,
      providerName: `${r.provider_first_name || ''} ${r.provider_last_name || ''}`.trim(),
      dayOfWeek: r.day_of_week,
      startTime: r.start_time ? String(r.start_time).slice(0, 5) : '',
      endTime: r.end_time ? String(r.end_time).slice(0, 5) : '',
      sessionType: r.session_type || 'REGULAR',
      serviceType: r.service_type || null,
      frequency: r.frequency || 'WEEKLY'
    }));

    res.json({
      ok: true,
      agencyId,
      filters: {
        providerId,
        schoolOrganizationId,
        officeLocationId,
        dayOfWeek,
        weekday: effectiveWeekday,
        hour,
        includeInactive,
        includeStaffHolds
      },
      providers: providers || [],
      organizations: organizations || [],
      offices: offices || [],
      schoolSlots,
      officeAvailability,
      virtualWorkingHours
    });
  } catch (e) {
    next(e);
  }
};

function diRatioOf(direct, indirect) {
  const d = Number(direct || 0);
  const i = Number(indirect || 0);
  if (d > 1e-9) return i / d;
  if (i > 1e-9) return Infinity;
  return 0;
}

function diRatioKind(ratio) {
  return directIndirectRatioKindFromRatio(ratio);
}

function diFmtPct(r) {
  if (r === null || r === undefined || !Number.isFinite(r)) return '—';
  return `${Math.round(r * 1000) / 10}%`;
}

function parseLocalDateOnlyYmd(ymd) {
  const s = String(ymd || '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
  const [y, m, d] = s.split('-').map((n) => parseInt(n, 10));
  if (!Number.isFinite(y) || !Number.isFinite(m) || !Number.isFinite(d)) return null;
  const dt = new Date(y, m - 1, d);
  if (dt.getFullYear() !== y || dt.getMonth() !== m - 1 || dt.getDate() !== d) return null;
  return dt;
}

function startOfLocalDay(d) {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

/** Calendar-based tenure from a DATE column (browser local timezone). */
function computeTenureMeta(startYmd) {
  const start = parseLocalDateOnlyYmd(startYmd);
  if (!start) {
    return {
      providerStartDate: null,
      tenureDaysElapsed: null,
      tenureYears: null,
      tenureMonths: null,
      tenureDaysRemainder: null,
      tenureHuman: null,
      nextAnniversaryDate: null,
      daysUntilNextAnniversary: null
    };
  }
  const start0 = startOfLocalDay(start);
  const today = startOfLocalDay(new Date());
  const ymd = String(startYmd).slice(0, 10);
  if (start0 > today) {
    return {
      providerStartDate: ymd,
      tenureDaysElapsed: null,
      tenureYears: null,
      tenureMonths: null,
      tenureDaysRemainder: null,
      tenureHuman: null,
      nextAnniversaryDate: null,
      daysUntilNextAnniversary: null
    };
  }
  const msPerDay = 86400000;
  const tenureDaysElapsed = Math.round((today - start0) / msPerDay);

  let yy = today.getFullYear() - start.getFullYear();
  let mo = today.getMonth() - start.getMonth();
  let da = today.getDate() - start.getDate();
  if (da < 0) {
    mo -= 1;
    const prevMonthLast = new Date(today.getFullYear(), today.getMonth(), 0);
    da += prevMonthLast.getDate();
  }
  if (mo < 0) {
    yy -= 1;
    mo += 12;
  }
  const parts = [];
  if (yy) parts.push(`${yy} year${yy === 1 ? '' : 's'}`);
  if (mo) parts.push(`${mo} month${mo === 1 ? '' : 's'}`);
  if (da || parts.length === 0) parts.push(`${da} day${da === 1 ? '' : 's'}`);
  const tenureHuman = parts.join(', ');

  const cy = today.getFullYear();
  let nextAnn = new Date(cy, start.getMonth(), start.getDate());
  if (nextAnn < today) {
    nextAnn = new Date(cy + 1, start.getMonth(), start.getDate());
  }
  const daysUntilNextAnniversary = Math.round((startOfLocalDay(nextAnn) - today) / msPerDay);
  const nextAnniversaryDate = `${nextAnn.getFullYear()}-${String(nextAnn.getMonth() + 1).padStart(2, '0')}-${String(nextAnn.getDate()).padStart(2, '0')}`;

  return {
    providerStartDate: ymd,
    tenureDaysElapsed,
    tenureYears: yy,
    tenureMonths: mo,
    tenureDaysRemainder: da,
    tenureHuman,
    nextAnniversaryDate,
    daysUntilNextAnniversary
  };
}

function diPayload(direct, indirect, extra = {}) {
  const d = Number(direct || 0);
  const i = Number(indirect || 0);
  const ratio = diRatioOf(d, i);
  const dPerI = i > 1e-9 ? d / i : null;
  return {
    ...extra,
    directHours: d,
    indirectHours: i,
    indirectToDirectRatio: Number.isFinite(ratio) ? ratio : null,
    indirectToDirectPct: diFmtPct(ratio),
    directToIndirectLabel:
      dPerI !== null && Number.isFinite(dPerI)
        ? `${Math.round(dPerI * 100) / 100} : 1`
        : d > 1e-9 && i <= 1e-9
          ? 'Direct only'
          : '—',
    kind: diRatioKind(ratio)
  };
}

/** Admin dashboard: hourly-flagged providers with direct/indirect hours from posted payroll (matches provider paycheck ratio semantics). */
export const hourlyWorkerDirectIndirectDashboard = async (req, res, next) => {
  try {
    const agencyId = await resolveAgencyId(req);
    if (!(await requireAgencyMembership(req, res, agencyId))) return;
    if (!canViewAvailabilityDashboard(req.user?.role)) {
      return res.status(403).json({ error: { message: 'Access denied' } });
    }

    const [periodRows] = await pool.execute(
      `SELECT id, label, period_start, period_end, status
       FROM payroll_periods
       WHERE agency_id = ?
         AND LOWER(status) IN ('posted','finalized')
       ORDER BY period_start DESC
       LIMIT 120`,
      [agencyId]
    );

    const payPeriods = (periodRows || []).map((r) => ({
      id: Number(r.id),
      label: r.label || '',
      periodStart: r.period_start ? String(r.period_start).slice(0, 10) : '',
      periodEnd: r.period_end ? String(r.period_end).slice(0, 10) : '',
      status: r.status || ''
    }));

    const [hourlyProviders] = await pool.execute(
      `SELECT DISTINCT u.id, u.first_name, u.last_name, u.email, u.provider_start_date
       FROM users u
       JOIN user_agencies ua ON ua.user_id = u.id AND ua.agency_id = ?
       WHERE (u.role IN ('provider') OR u.has_provider_access = TRUE)
         AND (u.is_hourly_worker = 1 OR u.is_hourly_worker = TRUE OR u.is_hourly_worker = '1')
         AND (u.is_archived IS NULL OR u.is_archived = FALSE)
         AND (u.is_active IS NULL OR u.is_active = TRUE)
         AND (u.status IS NULL OR UPPER(u.status) NOT IN ('ARCHIVED','PROSPECTIVE','INACTIVE_EMPLOYEE','TERMINATED_PENDING'))
       ORDER BY u.last_name ASC, u.first_name ASC, u.id ASC`,
      [agencyId]
    );

    const userIds = (hourlyProviders || []).map((p) => Number(p.id)).filter(Boolean);
    if (userIds.length === 0) {
      return res.json({ ok: true, agencyId, payPeriods, providers: [] });
    }

    const ph = userIds.map(() => '?').join(',');
    const [summaryRows] = await pool.execute(
      `SELECT
         ps.user_id,
         ps.payroll_period_id,
         ps.direct_hours,
         ps.indirect_hours,
         pp.period_start,
         pp.label
       FROM payroll_summaries ps
       JOIN payroll_periods pp ON pp.id = ps.payroll_period_id AND pp.agency_id = ps.agency_id
       WHERE ps.agency_id = ?
         AND ps.user_id IN (${ph})
         AND LOWER(pp.status) IN ('posted','finalized')
       ORDER BY pp.period_start DESC, ps.user_id ASC`,
      [agencyId, ...userIds]
    );

    const byUser = new Map();
    for (const uid of userIds) {
      byUser.set(uid, []);
    }
    for (const r of summaryRows || []) {
      const uid = Number(r.user_id);
      if (!byUser.has(uid)) continue;
      byUser.get(uid).push({
        payrollPeriodId: Number(r.payroll_period_id),
        periodStart: r.period_start ? String(r.period_start).slice(0, 10) : '',
        periodLabel: r.label || '',
        directHours: Number(r.direct_hours || 0),
        indirectHours: Number(r.indirect_hours || 0)
      });
    }

    const providers = (hourlyProviders || []).map((p) => {
      const userId = Number(p.id);
      const periods = byUser.get(userId) || [];
      const recentRaw = periods[0] || null;
      const sumD = periods.reduce((a, x) => a + Number(x.directHours || 0), 0);
      const sumI = periods.reduce((a, x) => a + Number(x.indirectHours || 0), 0);

      const recent = recentRaw
        ? diPayload(recentRaw.directHours, recentRaw.indirectHours, {
            payrollPeriodId: recentRaw.payrollPeriodId,
            periodLabel: recentRaw.periodLabel,
            periodStart: recentRaw.periodStart
          })
        : null;

      const allTime = diPayload(sumD, sumI, {
        periodCount: periods.length
      });

      const byPeriod = periods.map((row) => ({
        payrollPeriodId: row.payrollPeriodId,
        periodLabel: row.periodLabel,
        periodStart: row.periodStart,
        ...diPayload(row.directHours, row.indirectHours)
      }));

      const tenure = computeTenureMeta(p.provider_start_date);
      return {
        userId,
        providerName: `${p.first_name || ''} ${p.last_name || ''}`.trim(),
        email: p.email || '',
        recent,
        allTime,
        byPeriod,
        ...tenure
      };
    });

    res.json({ ok: true, agencyId, payPeriods, providers });
  } catch (e) {
    next(e);
  }
};

function fmtUnpaidUnitChunk(n) {
  const v = Number(n || 0);
  if (!Number.isFinite(v)) return '0';
  const s = (Math.round(v * 100) / 100).toFixed(2);
  return s.replace(/\.?0+$/, '');
}

function unpaidUnitsKind(total) {
  const t = Number(total || 0);
  if (!Number.isFinite(t) || t <= 1e-9) return 'green';
  if (t <= 10) return 'yellow';
  return 'red';
}

function unpaidPayload(noNote, draft, extra = {}) {
  const nn = Number(noNote || 0);
  const dd = Number(draft || 0);
  const total = nn + dd;
  const tu = fmtUnpaidUnitChunk(total);
  return {
    ...extra,
    noNoteUnits: nn,
    draftUnits: dd,
    totalUnits: total,
    totalUnitsLabel: `${tu} u`,
    breakdownLabel: `${fmtUnpaidUnitChunk(nn)} no-note · ${fmtUnpaidUnitChunk(dd)} draft`,
    kind: unpaidUnitsKind(total)
  };
}

/** Admin dashboard: all agency providers with no-note / draft-unpaid units from posted payroll summaries (matches payroll import semantics). */
export const agencyProviderNoNoteDraftUnpaidDashboard = async (req, res, next) => {
  try {
    const agencyId = await resolveAgencyId(req);
    if (!(await requireAgencyMembership(req, res, agencyId))) return;
    if (!canViewAvailabilityDashboard(req.user?.role)) {
      return res.status(403).json({ error: { message: 'Access denied' } });
    }

    const [periodRows] = await pool.execute(
      `SELECT id, label, period_start, period_end, status
       FROM payroll_periods
       WHERE agency_id = ?
         AND LOWER(status) IN ('posted','finalized')
       ORDER BY period_start DESC
       LIMIT 120`,
      [agencyId]
    );

    const payPeriods = (periodRows || []).map((r) => ({
      id: Number(r.id),
      label: r.label || '',
      periodStart: r.period_start ? String(r.period_start).slice(0, 10) : '',
      periodEnd: r.period_end ? String(r.period_end).slice(0, 10) : '',
      status: r.status || ''
    }));

    const [agencyProviders] = await pool.execute(
      `SELECT DISTINCT u.id, u.first_name, u.last_name, u.email, u.provider_start_date
       FROM users u
       JOIN user_agencies ua ON ua.user_id = u.id AND ua.agency_id = ?
       WHERE (u.role IN ('provider') OR u.has_provider_access = TRUE)
         AND (u.is_archived IS NULL OR u.is_archived = FALSE)
         AND (u.is_active IS NULL OR u.is_active = TRUE)
         AND (u.status IS NULL OR UPPER(u.status) NOT IN ('ARCHIVED','PROSPECTIVE','INACTIVE_EMPLOYEE','TERMINATED_PENDING'))
       ORDER BY u.last_name ASC, u.first_name ASC, u.id ASC`,
      [agencyId]
    );

    const userIds = (agencyProviders || []).map((p) => Number(p.id)).filter(Boolean);
    if (userIds.length === 0) {
      return res.json({ ok: true, agencyId, payPeriods, providers: [] });
    }

    const ph = userIds.map(() => '?').join(',');
    const [summaryRows] = await pool.execute(
      `SELECT
         ps.user_id,
         ps.payroll_period_id,
         ps.no_note_units,
         ps.draft_units,
         pp.period_start,
         pp.period_end,
         pp.label
       FROM payroll_summaries ps
       JOIN payroll_periods pp ON pp.id = ps.payroll_period_id AND pp.agency_id = ps.agency_id
       WHERE ps.agency_id = ?
         AND ps.user_id IN (${ph})
         AND LOWER(pp.status) IN ('posted','finalized')
       ORDER BY pp.period_start DESC, ps.user_id ASC`,
      [agencyId, ...userIds]
    );

    const byUser = new Map();
    for (const uid of userIds) {
      byUser.set(uid, []);
    }
    for (const r of summaryRows || []) {
      const uid = Number(r.user_id);
      if (!byUser.has(uid)) continue;
      byUser.get(uid).push({
        payrollPeriodId: Number(r.payroll_period_id),
        periodStart: r.period_start ? String(r.period_start).slice(0, 10) : '',
        periodEnd: r.period_end ? String(r.period_end).slice(0, 10) : '',
        periodLabel: r.label || '',
        noNoteUnits: Number(r.no_note_units || 0),
        draftUnits: Number(r.draft_units || 0)
      });
    }

    const providers = (agencyProviders || []).map((p) => {
      const userId = Number(p.id);
      const periods = byUser.get(userId) || [];
      const recentRaw = periods[0] || null;
      const sumNn = periods.reduce((a, x) => a + Number(x.noNoteUnits || 0), 0);
      const sumDd = periods.reduce((a, x) => a + Number(x.draftUnits || 0), 0);

      const recent = recentRaw
        ? unpaidPayload(recentRaw.noNoteUnits, recentRaw.draftUnits, {
            payrollPeriodId: recentRaw.payrollPeriodId,
            periodLabel: recentRaw.periodLabel,
            periodStart: recentRaw.periodStart,
            periodEnd: recentRaw.periodEnd
          })
        : null;

      const allTime =
        periods.length > 0
          ? unpaidPayload(sumNn, sumDd, {
              periodCount: periods.length
            })
          : null;

      const byPeriod = periods.map((row) => ({
        payrollPeriodId: row.payrollPeriodId,
        periodLabel: row.periodLabel,
        periodStart: row.periodStart,
        periodEnd: row.periodEnd,
        ...unpaidPayload(row.noNoteUnits, row.draftUnits)
      }));

      const tenure = computeTenureMeta(p.provider_start_date);
      return {
        userId,
        providerName: `${p.first_name || ''} ${p.last_name || ''}`.trim(),
        email: p.email || '',
        recent,
        allTime,
        byPeriod,
        ...tenure
      };
    });

    res.json({ ok: true, agencyId, payPeriods, providers });
  } catch (e) {
    next(e);
  }
};

export const providerAppTracker = async (req, res, next) => {
  try {
    const agencyId = await resolveAgencyId(req);
    if (!(await requireAgencyMembership(req, res, agencyId))) return;
    if (!canViewAvailabilityDashboard(req.user?.role)) {
      return res.status(403).json({ error: { message: 'Access denied' } });
    }

    const [providers] = await pool.execute(
      `SELECT DISTINCT u.id, u.first_name, u.last_name, u.email
       FROM users u
       JOIN user_agencies ua ON ua.user_id = u.id AND ua.agency_id = ?
       WHERE (u.role IN ('provider') OR u.has_provider_access = TRUE)
         AND (u.is_archived IS NULL OR u.is_archived = FALSE)
         AND (u.is_active IS NULL OR u.is_active = TRUE)
         AND (u.status IS NULL OR UPPER(u.status) NOT IN ('ARCHIVED','PROSPECTIVE','INACTIVE_EMPLOYEE','TERMINATED_PENDING'))
       ORDER BY u.last_name ASC, u.first_name ASC, u.id ASC`,
      [agencyId]
    );

    const providerIds = (providers || []).map((p) => Number(p.id)).filter(Boolean);
    if (providerIds.length === 0) {
      return res.json({ ok: true, agencyId, providers: [] });
    }

    const providerPlaceholders = providerIds.map(() => '?').join(',');
    const [loginRows] = await pool.execute(
      `SELECT
         user_id,
         MIN(created_at) AS first_login_at,
         MAX(created_at) AS last_login_at
       FROM user_activity_log
       WHERE action_type = 'login'
         AND user_id IN (${providerPlaceholders})
       GROUP BY user_id`,
      providerIds
    );
    const loginByUserId = new Map(
      (loginRows || []).map((r) => [
        Number(r.user_id),
        {
          first_login_at: r.first_login_at || null,
          last_login_at: r.last_login_at || null
        }
      ])
    );

    let assignmentRows = [];
    try {
      const [rows] = await pool.execute(
        `SELECT
           psa.provider_user_id,
           psa.school_organization_id,
           s.name AS school_name,
           MIN(psa.created_at) AS assigned_at,
           psaa.first_access_at,
           psaa.last_access_at
         FROM provider_school_assignments psa
         JOIN agencies s
           ON s.id = psa.school_organization_id
         JOIN organization_affiliations oa
           ON oa.organization_id = psa.school_organization_id
          AND oa.agency_id = ?
          AND oa.is_active = TRUE
         LEFT JOIN provider_school_portal_access psaa
           ON psaa.provider_user_id = psa.provider_user_id
          AND psaa.school_organization_id = psa.school_organization_id
         WHERE psa.provider_user_id IN (${providerPlaceholders})
           AND psa.is_active = TRUE
         GROUP BY
           psa.provider_user_id,
           psa.school_organization_id,
           s.name,
           psaa.first_access_at,
           psaa.last_access_at
         ORDER BY s.name ASC`,
        [agencyId, ...providerIds]
      );
      assignmentRows = rows || [];
    } catch (e) {
      if (e?.code !== 'ER_NO_SUCH_TABLE') throw e;
      const [rows] = await pool.execute(
        `SELECT
           psa.provider_user_id,
           psa.school_organization_id,
           s.name AS school_name,
           MIN(psa.created_at) AS assigned_at,
           NULL AS first_access_at,
           NULL AS last_access_at
         FROM provider_school_assignments psa
         JOIN agencies s
           ON s.id = psa.school_organization_id
         JOIN organization_affiliations oa
           ON oa.organization_id = psa.school_organization_id
          AND oa.agency_id = ?
          AND oa.is_active = TRUE
         WHERE psa.provider_user_id IN (${providerPlaceholders})
           AND psa.is_active = TRUE
         GROUP BY
           psa.provider_user_id,
           psa.school_organization_id,
           s.name
         ORDER BY s.name ASC`,
        [agencyId, ...providerIds]
      );
      assignmentRows = rows || [];
    }

    const schoolsByProviderId = new Map();
    for (const row of assignmentRows || []) {
      const pid = Number(row.provider_user_id || 0);
      if (!pid) continue;
      if (!schoolsByProviderId.has(pid)) schoolsByProviderId.set(pid, []);
      schoolsByProviderId.get(pid).push({
        schoolOrganizationId: Number(row.school_organization_id || 0) || null,
        schoolName: row.school_name || '',
        assignedAt: row.assigned_at || null,
        firstPortalAccessAt: row.first_access_at || null,
        lastPortalAccessAt: row.last_access_at || null
      });
    }

    const out = (providers || []).map((p) => {
      const pid = Number(p.id);
      const login = loginByUserId.get(pid) || {};
      return {
        providerId: pid,
        firstName: p.first_name || '',
        lastName: p.last_name || '',
        email: p.email || '',
        firstLoginAt: login.first_login_at || null,
        lastLoginAt: login.last_login_at || null,
        schools: schoolsByProviderId.get(pid) || []
      };
    });

    res.json({
      ok: true,
      agencyId,
      providers: out
    });
  } catch (e) {
    next(e);
  }
};

export const searchAvailability = async (req, res, next) => {
  try {
    const agencyId = await resolveAgencyId(req);
    if (!(await requireAgencyMembership(req, res, agencyId))) return;
    if (!canManageAvailability(req.user?.role)) return res.status(403).json({ error: { message: 'Access denied' } });

    const officeId = req.query.officeId ? parseIntSafe(req.query.officeId) : null;
    const schoolOrgId = req.query.schoolOrgId ? parseIntSafe(req.query.schoolOrgId) : null;
    const weekStart = String(req.query.weekStart || '').slice(0, 10);
    const weekStartDate = /^\d{4}-\d{2}-\d{2}$/.test(weekStart) ? weekStart : toYmd(startOfWeekMonday(new Date()));
    const skillIdsRaw = String(req.query.skillIds || '').trim();
    const skillIds = skillIdsRaw
      ? skillIdsRaw.split(',').map((x) => parseIntSafe(x)).filter((n) => Number.isInteger(n) && n > 0)
      : [];

    // Office requests (pending)
    let officeReqWhere = `r.agency_id = ? AND r.status = 'PENDING'`;
    const officeReqParams = [agencyId];
    if (officeId) {
      // preferred_office_ids_json NULL means "any"
      officeReqWhere += ` AND (r.preferred_office_ids_json IS NULL OR JSON_CONTAINS(r.preferred_office_ids_json, CAST(? AS JSON), '$'))`;
      officeReqParams.push(String(officeId));
    }
    const [officeReqRows] = await pool.execute(
      `SELECT r.id, r.provider_id, r.preferred_office_ids_json, r.notes, r.created_at,
              u.first_name, u.last_name
       FROM provider_office_availability_requests r
       JOIN users u ON u.id = r.provider_id
       WHERE ${officeReqWhere}
       ORDER BY r.created_at DESC
       LIMIT 500`,
      officeReqParams
    );

    // School requests (pending)
    let schoolReqWhere = `r.agency_id = ? AND r.status = 'PENDING'`;
    const schoolReqParams = [agencyId];
    if (schoolOrgId) {
      schoolReqWhere += ` AND (r.preferred_school_org_ids_json IS NULL OR JSON_CONTAINS(r.preferred_school_org_ids_json, CAST(? AS JSON), '$'))`;
      schoolReqParams.push(String(schoolOrgId));
    }
    const [schoolReqRows] = await pool.execute(
      `SELECT r.id, r.provider_id, r.preferred_school_org_ids_json, r.notes, r.created_at,
              u.first_name, u.last_name
       FROM provider_school_availability_requests r
       JOIN users u ON u.id = r.provider_id
       WHERE ${schoolReqWhere}
       ORDER BY r.created_at DESC
       LIMIT 500`,
      schoolReqParams
    );

    // Skill Builder confirmations for weekStartDate
    const skillJoin =
      skillIds.length > 0
        ? `JOIN provider_available_skills pas ON pas.provider_id = c.provider_id AND pas.agency_id = c.agency_id AND pas.skill_id IN (${skillIds.map(() => '?').join(',')})`
        : '';
    const skillParams = skillIds.length > 0 ? skillIds : [];

    const [skillBuilderConfirmRows] = await pool.execute(
      `SELECT
         c.provider_id,
         u.first_name,
         u.last_name,
         c.week_start_date,
         c.confirmed_at
       FROM provider_skill_builder_availability_confirmations c
       ${skillJoin}
       JOIN users u ON u.id = c.provider_id
       WHERE c.agency_id = ?
         AND c.confirmed_at IS NOT NULL
         AND c.week_start_date = ?
       ORDER BY u.last_name ASC, u.first_name ASC`,
      [...skillParams, agencyId, weekStartDate]
    );

    const skillBuilderProviderIds = Array.from(
      new Set((skillBuilderConfirmRows || []).map((r) => Number(r.provider_id)).filter((n) => Number.isInteger(n) && n > 0))
    );
    let skillBuilderBlocksByProvider = new Map();
    if (skillBuilderProviderIds.length) {
      const placeholders = skillBuilderProviderIds.map(() => '?').join(',');
      const [blockRows] = await pool.execute(
        `SELECT provider_id, day_of_week, block_type, start_time, end_time, depart_from, depart_time, is_booked
         FROM provider_skill_builder_availability
         WHERE agency_id = ?
           AND provider_id IN (${placeholders})
         ORDER BY provider_id ASC,
                  FIELD(day_of_week,'Monday','Tuesday','Wednesday','Thursday','Friday','Saturday','Sunday'),
                  start_time ASC`,
        [agencyId, ...skillBuilderProviderIds]
      );
      skillBuilderBlocksByProvider = (blockRows || []).reduce((acc, b) => {
        const pid = Number(b.provider_id);
        if (!acc.has(pid)) acc.set(pid, []);
        acc.get(pid).push({
          dayOfWeek: b.day_of_week,
          blockType: b.block_type,
          startTime: String(b.start_time || '').slice(0, 5),
          endTime: String(b.end_time || '').slice(0, 5),
          departFrom: String(b.depart_from || '').trim(),
          departTime: b.depart_time ? String(b.depart_time).slice(0, 5) : '',
          isBooked: b.is_booked === true || b.is_booked === 1 || b.is_booked === '1'
        });
        return acc;
      }, new Map());
    }

    // Optional: office availability grid (provider_in_office_availability) if officeId provided
    let inOffice = [];
    if (officeId) {
      try {
        const [rows] = await pool.execute(
          `SELECT a.provider_id, u.first_name, u.last_name, a.weekday, a.hour
           FROM provider_in_office_availability a
           JOIN users u ON u.id = a.provider_id
           WHERE a.office_location_id = ?
             AND a.is_available = TRUE
           ORDER BY u.last_name ASC, u.first_name ASC, a.weekday ASC, a.hour ASC`,
          [officeId]
        );
        inOffice = rows || [];
      } catch (e) {
        if (e?.code !== 'ER_NO_SUCH_TABLE') throw e;
      }
    }

    // Shape results
    const skillBuilderByProvider = new Map();
    for (const r of skillBuilderConfirmRows || []) {
      const pid = Number(r.provider_id);
      if (!skillBuilderByProvider.has(pid)) {
        const wk = sqlDateValueToYmd(r.week_start_date);
        skillBuilderByProvider.set(pid, {
          providerId: pid,
          providerName: `${r.first_name || ''} ${r.last_name || ''}`.trim(),
          weekStartDate: wk,
          confirmedAt: r.confirmed_at,
          blocks: skillBuilderBlocksByProvider.get(pid) || []
        });
      }
    }

    res.json({
      ok: true,
      agencyId,
      filters: { officeId, schoolOrgId, weekStart: weekStartDate, skillIds },
      officeRequests: (officeReqRows || []).map((r) => ({
        id: r.id,
        providerId: r.provider_id,
        providerName: `${r.first_name || ''} ${r.last_name || ''}`.trim(),
        preferredOfficeIds: r.preferred_office_ids_json ? JSON.parse(r.preferred_office_ids_json) : [],
        notes: r.notes || '',
        createdAt: r.created_at
      })),
      schoolRequests: (schoolReqRows || []).map((r) => ({
        id: r.id,
        providerId: r.provider_id,
        providerName: `${r.first_name || ''} ${r.last_name || ''}`.trim(),
        preferredSchoolOrgIds: r.preferred_school_org_ids_json ? JSON.parse(r.preferred_school_org_ids_json) : [],
        notes: r.notes || '',
        createdAt: r.created_at
      })),
      skillBuilderAvailability: Array.from(skillBuilderByProvider.values()),
      inOfficeAvailability: inOffice
    });
  } catch (e) {
    next(e);
  }
};

export const listPublicAppointmentRequests = async (req, res, next) => {
  try {
    const agencyId = await resolveAgencyId(req);
    if (!(await requireAgencyMembership(req, res, agencyId))) return;
    if (!canManageAvailability(req.user?.role)) return res.status(403).json({ error: { message: 'Access denied' } });

    let rows = [];
    try {
      rows = await PublicAppointmentRequest.listPending({ agencyId, limit: 300 });
    } catch (e) {
      if (e?.code === 'ER_NO_SUCH_TABLE') return res.json({ ok: true, agencyId, requests: [] });
      throw e;
    }

    const ids = Array.from(new Set((rows || []).map((r) => Number(r.provider_id)).filter((n) => Number.isInteger(n) && n > 0)));
    const providerNames = new Map();
    if (ids.length) {
      const placeholders = ids.map(() => '?').join(',');
      const [urows] = await pool.execute(
        `SELECT id, first_name, last_name
         FROM users
         WHERE id IN (${placeholders})`,
        ids
      );
      for (const u of urows || []) {
        providerNames.set(Number(u.id), `${u.first_name || ''} ${u.last_name || ''}`.trim());
      }
    }

    res.json({
      ok: true,
      agencyId,
      requests: (rows || []).map((r) => ({
        id: r.id,
        providerId: r.provider_id,
        providerName: providerNames.get(Number(r.provider_id)) || `#${r.provider_id}`,
        modality: r.modality,
        bookingMode: r.booking_mode || null,
        programType: r.program_type || null,
        requestedStartAt: r.requested_start_at,
        requestedEndAt: r.requested_end_at,
        clientName: r.client_name,
        clientEmail: r.client_email,
        clientPhone: r.client_phone,
        clientInitials: r.client_initials || null,
        matchedClientId: r.matched_client_id || null,
        createdClientId: r.created_client_id || null,
        createdGuardianUserId: r.created_guardian_user_id || null,
        notes: r.notes || '',
        status: r.status,
        serviceType: r.service_type || null,
        sessionType: r.session_type || null,
        appointmentRole: r.appointment_role || null,
        evalRequired: r.eval_required === 1 || r.eval_required === true,
        pairedRequestId: r.paired_request_id || null,
        subjectArea: r.subject_area || null,
        clientGradeLevel: r.client_grade_level || null,
        createdAt: r.created_at,
        linkedOfficeEventId: r.linked_office_event_id || null,
        linkedSessionId: r.linked_session_id || null
      }))
    });
  } catch (e) {
    next(e);
  }
};

export const setPublicAppointmentRequestStatus = async (req, res, next) => {
  try {
    const agencyId = await resolveAgencyId(req);
    if (!(await requireAgencyMembership(req, res, agencyId))) return;
    if (!canManageAvailability(req.user?.role)) return res.status(403).json({ error: { message: 'Access denied' } });

    const requestId = parseIntSafe(req.params.id);
    if (!requestId) return res.status(400).json({ error: { message: 'Invalid request id' } });

    const status = String(req.body?.status || '').trim().toUpperCase();
    if (!['APPROVED', 'DECLINED', 'CANCELLED'].includes(status)) {
      return res.status(400).json({ error: { message: 'status must be APPROVED, DECLINED, or CANCELLED' } });
    }

    try {
      const existing = await PublicAppointmentRequest.findById({ agencyId, requestId });
      if (!existing) return res.status(404).json({ error: { message: 'Request not found' } });

      const { replacementOffers } = await import('../services/appointmentReplacementOffer.service.js');
      const privateDecision = await replacementOffers.decideRequest({ agencyId, requestId, status, actorUserId: req.user.id });
      if (privateDecision) return res.json(privateDecision);

      const existingStatus = String(existing.status || '').toUpperCase();

      // PENDING_EVAL = session is waiting for its paired evaluation to be approved first.
      // Approving it directly is blocked; it can only be declined or cancelled manually.
      if (existingStatus === 'PENDING_EVAL') {
        if (status === 'APPROVED') {
          return res.status(409).json({
            error: {
              message: 'This session is waiting for its paired evaluation appointment to be approved first. Approve the evaluation request to unlock this one.'
            }
          });
        }
        // Allow DECLINED / CANCELLED of PENDING_EVAL requests
      } else if (existingStatus !== 'PENDING') {
        return res.status(409).json({ error: { message: `Request already ${String(existing.status || '').toLowerCase()}` } });
      }

      if (status === 'APPROVED') {
        const stillAvailable = await requestStillAvailable({ agencyId, requestRow: existing });
        if (!stillAvailable) {
          return res.status(409).json({
            error: {
              message: 'Requested time is no longer available. Refresh and ask client to select a new slot.'
            }
          });
        }
      }

      const ok = await PublicAppointmentRequest.setStatus({ agencyId, requestId, status });
      if (!ok) return res.status(404).json({ error: { message: 'Request not found' } });

      let updatedRow = null;
      let linkedOfficeEventId = null;

      if (status === 'APPROVED') {
        updatedRow = await PublicAppointmentRequest.findById({ agencyId, requestId });
        if (updatedRow) {
          await ensureClientProviderLinkedForRequest({ requestRow: updatedRow, actorUserId: req.user?.id || null });

          const modality = String(updatedRow.modality || '').toUpperCase();
          const serviceType = String(updatedRow.service_type || '').toLowerCase();
          const isTutoring = serviceType === 'tutoring';

          // For IN_PERSON requests: find the matching ASSIGNED_AVAILABLE office_event and book it.
          if (modality === 'IN_PERSON') {
            linkedOfficeEventId = await bookOfficeEventForPublicRequest({
              requestRow: updatedRow,
              actorUserId: req.user?.id || null
            });
            if (linkedOfficeEventId) {
              try {
                await pool.execute(
                  `UPDATE public_appointment_requests
                   SET linked_office_event_id = ?, updated_at = CURRENT_TIMESTAMP
                   WHERE id = ?`,
                  [linkedOfficeEventId, requestId]
                );
              } catch {
                // Column may not exist if migration 865 hasn't run — non-fatal
              }
            }
          }

          // For tutoring requests: create a learning_class_session so the provider
          // can launch the session directly from the approval notification.
          if (isTutoring) {
            try {
              const linkedSessionId = await createTutoringSessionForPublicRequest({
                requestRow: updatedRow,
                linkedOfficeEventId,
                agencyId,
                actorUserId: req.user?.id || null
              });
              if (linkedSessionId) {
                await pool.execute(
                  `UPDATE public_appointment_requests
                   SET linked_session_id = ?, updated_at = CURRENT_TIMESTAMP
                   WHERE id = ?`,
                  [linkedSessionId, requestId]
                );
                linkedOfficeEventId = linkedOfficeEventId || null;
              }
            } catch (e) {
              // Non-fatal — log but don't block the approval
              console.warn('[tutoring-session-create] failed:', e?.message || e);
            }
          }

          // Evaluation approval → unblock the paired session request (PENDING_EVAL → PENDING)
          const appointmentRole = String(updatedRow.appointment_role || '').toLowerCase();
          const pairedRequestId = Number(updatedRow.paired_request_id || 0);
          if (appointmentRole === 'evaluation' && pairedRequestId) {
            try {
              await pool.execute(
                `UPDATE public_appointment_requests
                 SET status = 'PENDING', updated_at = CURRENT_TIMESTAMP
                 WHERE id = ?
                   AND agency_id = ?
                   AND UPPER(COALESCE(status, 'PENDING_EVAL')) = 'PENDING_EVAL'`,
                [pairedRequestId, agencyId]
              );
              // Notify guardian/client that eval was approved and session is now ready
              const [pairedRow] = await pool.execute(
                `SELECT * FROM public_appointment_requests WHERE id = ? LIMIT 1`,
                [pairedRequestId]
              );
              if (pairedRow?.[0]) {
                const guardianEmail = String(pairedRow[0].client_email || '').trim();
                const clientName = String(pairedRow[0].client_name || 'Client').trim();
                const sessionStart = pairedRow[0].requested_start_at;
                const sessionTimeLabel = sessionStart
                  ? new Date(String(sessionStart).replace(' ', 'T')).toLocaleString('en-US', {
                      weekday: 'short', month: 'short', day: 'numeric',
                      hour: 'numeric', minute: '2-digit', hour12: true
                    })
                  : 'your scheduled time';
                if (guardianEmail && EmailService.isConfigured()) {
                  await EmailService.send({
                    to: guardianEmail,
                    subject: `Evaluation approved — your tutoring session is now being reviewed`,
                    text: `Hi ${clientName},\n\nYour evaluation appointment has been approved! Your tutoring session request for ${sessionTimeLabel} is now in our queue for final approval. You will hear from us shortly.\n\nThank you.`,
                    html: `<p>Hi <strong>${clientName}</strong>,</p><p>Your evaluation appointment has been approved! Your tutoring session request for <strong>${sessionTimeLabel}</strong> is now in our queue for final approval. You will hear from us shortly.</p><p>Thank you.</p>`
                  }).catch(() => {});
                }
              }
            } catch {
              // Non-fatal — eval approval still succeeded
            }
          }
        }
      }

      const postUpdate = updatedRow || (await PublicAppointmentRequest.findById({ agencyId, requestId }));
      if (postUpdate) {
        await sendPublicRequestDecisionNotifications({
          agencyId,
          requestRow: postUpdate,
          status,
          actorUserId: req.user?.id || null,
          linkedOfficeEventId
        });
      }
    } catch (e) {
      if (e?.code === 'ER_NO_SUCH_TABLE') return res.status(409).json({ error: { message: 'Migrations not applied yet' } });
      throw e;
    }

    res.json({ ok: true, linkedOfficeEventId });
  } catch (e) {
    next(e);
  }
};

export const getAdminPendingCounts = async (req, res, next) => {
  try {
    if (!canManageAvailability(req.user?.role)) {
      return res.status(403).json({ error: { message: 'Access denied' } });
    }

    const role = String(req.user?.role || '').toLowerCase();
    const requestedAgencyId = parseIntSafe(req.query?.agencyId);
    let officeRequestsPending = 0;
    let schoolRequestsPending = 0;
    let scopedAgencyIds = null;

    if (requestedAgencyId) {
      if (role !== 'super_admin') {
        const agencies = await User.getAgencies(req.user.id);
        const permitted = (agencies || []).some((agency) => Number(agency?.id) === Number(requestedAgencyId));
        if (!permitted) return res.status(403).json({ error: { message: 'Access denied' } });
      }
      scopedAgencyIds = [requestedAgencyId];
    } else if (role !== 'super_admin') {
      const agencies = await User.getAgencies(req.user.id);
      scopedAgencyIds = (agencies || [])
        .map((agency) => parseIntSafe(agency?.id))
        .filter((id) => Number.isInteger(id) && id > 0);
    }

    if (role === 'super_admin' && !scopedAgencyIds) {
      try {
        const [[o]] = await pool.execute(
          `SELECT COUNT(*) AS c FROM provider_office_availability_requests WHERE status = 'PENDING'`
        );
        const [[s]] = await pool.execute(
          `SELECT COUNT(*) AS c FROM provider_school_availability_requests WHERE status = 'PENDING'`
        );
        officeRequestsPending = Number(o?.c || 0);
        schoolRequestsPending = Number(s?.c || 0);
      } catch (e) {
        if (e?.code === 'ER_NO_SUCH_TABLE') {
          officeRequestsPending = 0;
          schoolRequestsPending = 0;
        } else {
          throw e;
        }
      }
    } else {
      if (!scopedAgencyIds?.length) {
        return res.json({ ok: true, officeRequestsPending: 0, schoolRequestsPending: 0, total: 0 });
      }
      const placeholders = scopedAgencyIds.map(() => '?').join(',');
      try {
        const [[o]] = await pool.execute(
          `SELECT COUNT(*) AS c
           FROM provider_office_availability_requests
           WHERE status = 'PENDING' AND agency_id IN (${placeholders})`,
          scopedAgencyIds
        );
        const [[s]] = await pool.execute(
          `SELECT COUNT(*) AS c
           FROM provider_school_availability_requests
           WHERE status = 'PENDING' AND agency_id IN (${placeholders})`,
          scopedAgencyIds
        );
        officeRequestsPending = Number(o?.c || 0);
        schoolRequestsPending = Number(s?.c || 0);
      } catch (e) {
        if (e?.code === 'ER_NO_SUCH_TABLE') {
          officeRequestsPending = 0;
          schoolRequestsPending = 0;
        } else {
          throw e;
        }
      }
    }

    res.json({
      ok: true,
      officeRequestsPending,
      schoolRequestsPending,
      total: officeRequestsPending + schoolRequestsPending
    });
  } catch (e) {
    next(e);
  }
};

export const getPublicProviderLinkInfo = async (req, res, next) => {
  try {
    const agencyId = await resolveAgencyId(req);
    if (!(await requireAgencyMembership(req, res, agencyId))) return;
    if (!canManageAvailability(req.user?.role)) return res.status(403).json({ error: { message: 'Access denied' } });

    const [rows] = await pool.execute(
      `SELECT id, slug, name, public_availability_enabled, public_availability_access_key, feature_flags
       FROM agencies
       WHERE id = ?
       LIMIT 1`,
      [agencyId]
    );
    const agency = rows?.[0] || null;
    if (!agency) return res.status(404).json({ error: { message: 'Agency not found' } });

    const enabled = isPublicProviderFinderFeatureEnabled(agency);
    let key = String(agency.public_availability_access_key || '').trim();
    if (!key) {
      key = crypto.randomBytes(18).toString('base64url');
      await pool.execute(
        `UPDATE agencies
         SET public_availability_access_key = ?
         WHERE id = ?`,
        [key, agencyId]
      );
    }

    res.json({
      ok: true,
      agencyId: Number(agency.id),
      agencyName: agency.name || '',
      agencySlug: agency.slug || '',
      publicAvailabilityEnabled: enabled,
      publicAvailabilityAccessKey: key,
      providerFinderUrl: buildProviderFinderPublicUrl({ agencyId, key })
    });
  } catch (e) {
    next(e);
  }
};

export const rotatePublicProviderLinkKey = async (req, res, next) => {
  try {
    const agencyId = await resolveAgencyId(req);
    if (!(await requireAgencyMembership(req, res, agencyId))) return;
    if (!canManageAvailability(req.user?.role)) return res.status(403).json({ error: { message: 'Access denied' } });

    const key = crypto.randomBytes(24).toString('base64url');
    const [result] = await pool.execute(
      `UPDATE agencies
       SET public_availability_access_key = ?
       WHERE id = ?`,
      [key, agencyId]
    );
    if (!Number(result?.affectedRows || 0)) {
      return res.status(404).json({ error: { message: 'Agency not found' } });
    }

    const [rows] = await pool.execute(
      `SELECT id, slug, name, public_availability_enabled, feature_flags
       FROM agencies
       WHERE id = ?
       LIMIT 1`,
      [agencyId]
    );
    const agency = rows?.[0] || null;
    res.json({
      ok: true,
      agencyId: Number(agency?.id || agencyId),
      agencyName: agency?.name || '',
      agencySlug: agency?.slug || '',
      publicAvailabilityEnabled: isPublicProviderFinderFeatureEnabled(agency || {}),
      publicAvailabilityAccessKey: key,
      providerFinderUrl: buildProviderFinderPublicUrl({ agencyId, key })
    });
  } catch (e) {
    next(e);
  }
};
