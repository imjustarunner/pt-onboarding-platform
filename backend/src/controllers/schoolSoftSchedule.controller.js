import pool from '../config/database.js';
import { filterAdministrativeCareCandidates, isAdministrativeCareCandidate, requireStaffCareEligibility } from '../services/staffCareEligibility.service.js';
import User from '../models/User.model.js';
import Agency from '../models/Agency.model.js';
import Client from '../models/Client.model.js';
import OrganizationAffiliation from '../models/OrganizationAffiliation.model.js';
import AgencySchool from '../models/AgencySchool.model.js';
import { publicUploadsUrlFromStoredPath } from '../utils/uploads.js';
import { adjustProviderSlots, clientStatusConsumesProviderSlot } from '../services/providerSlots.service.js';
import { syncSchoolPortalDayProvider } from '../services/schoolPortalDaySync.service.js';
import { annotateSchoolSlotLinks, assertLinkedSchoolSlotPlanningEdits } from '../services/schoolAppointmentTransition.service.js';
import { enqueueD11ComplianceEnsure } from '../services/d11Compliance.service.js';
import { bumpGradeCanonical } from '../utils/clientGrade.js';
import { computeCurrentSchoolYearLabel, normalizeSchoolYearLabel } from '../utils/schoolYear.js';
import {
  getSupervisorSuperviseeIds,
  isSupervisorActor,
  supervisorHasSuperviseeInSchool
} from '../utils/supervisorSchoolAccess.js';

const allowedDays = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'];

const normalizeDay = (d) => {
  const s = String(d || '').trim();
  return allowedDays.includes(s) ? s : null;
};

const normalizeTime = (t) => {
  const s = String(t || '').trim();
  if (!s) return null;
  if (/^\d{2}:\d{2}$/.test(s)) return `${s}:00`;
  if (/^\d{2}:\d{2}:\d{2}$/.test(s)) return s;
  return null;
};

const timeToMinutes = (t) => {
  const s = String(t || '').slice(0, 8);
  const m = s.match(/^(\d{2}):(\d{2})(?::(\d{2}))?$/);
  if (!m) return null;
  const hh = parseInt(m[1], 10);
  const mm = parseInt(m[2], 10);
  if (!Number.isFinite(hh) || !Number.isFinite(mm)) return null;
  return hh * 60 + mm;
};

const minutesToTime = (mins) => {
  const m = Number(mins);
  if (!Number.isFinite(m)) return null;
  const hh = Math.max(0, Math.min(23, Math.floor(m / 60)));
  const mm = Math.max(0, Math.min(59, Math.floor(m % 60)));
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}:00`;
};

async function providerHasSchoolAccess({ providerUserId, schoolOrganizationId }) {
  const uid = parseInt(providerUserId, 10);
  const orgId = parseInt(schoolOrganizationId, 10);
  if (!uid || !orgId) return false;

  // Prefer provider/day assignment table; fall back to active client-provider assignments.
  try {
    const [rows] = await pool.execute(
      `SELECT 1
       FROM provider_school_assignments psa
       WHERE psa.school_organization_id = ?
         AND psa.provider_user_id = ?
         AND psa.is_active = TRUE
       LIMIT 1`,
      [orgId, uid]
    );
    if (rows?.[0]) return true;
  } catch (e) {
    const msg = String(e?.message || '');
    const missing =
      msg.includes("doesn't exist") ||
      msg.includes('ER_NO_SUCH_TABLE') ||
      msg.includes('Unknown column') ||
      msg.includes('ER_BAD_FIELD_ERROR');
    if (!missing) throw e;
  }

  try {
    const [rows] = await pool.execute(
      `SELECT 1
       FROM client_provider_assignments cpa
       WHERE cpa.organization_id = ?
         AND cpa.provider_user_id = ?
         AND cpa.is_active = TRUE
       LIMIT 1`,
      [orgId, uid]
    );
    return !!rows?.[0];
  } catch (e) {
    const msg = String(e?.message || '');
    const missing =
      msg.includes("doesn't exist") ||
      msg.includes('ER_NO_SUCH_TABLE') ||
      msg.includes('Unknown column') ||
      msg.includes('ER_BAD_FIELD_ERROR');
    if (missing) return false;
    throw e;
  }
}

function isSelfProviderRole(role) {
  const r = String(role || '').toLowerCase();
  return (
    r === 'provider' ||
    r === 'provider_plus' ||
    r === 'intern' ||
    r === 'intern_plus' ||
    r === 'clinical_practice_assistant'
  );
}

async function ensureSchoolAccess(req, schoolId) {
  const schoolOrgId = parseInt(schoolId, 10);
  if (!schoolOrgId) return { ok: false, status: 400, message: 'Invalid schoolId' };

  const school = await Agency.findById(schoolOrgId);
  if (!school) return { ok: false, status: 404, message: 'School organization not found' };
  const orgType = String(school.organization_type || 'agency').toLowerCase();
  if (orgType !== 'school') return { ok: false, status: 400, message: 'This endpoint is only available for school organizations' };

  if (req.user?.role !== 'super_admin') {
    const orgs = await User.getAgencies(req.user.id);
    const hasDirect = (orgs || []).some((o) => parseInt(o.id, 10) === schoolOrgId);
    if (!hasDirect) {
      const role = String(req.user?.role || '').toLowerCase();

      // Providers often have school access via schedule/client assignments without user_agencies membership.
      // Grant that path before supervisor-limited access so they can still edit their own assigned days.
      if (isSelfProviderRole(role)) {
        const hasProviderAccess = await providerHasSchoolAccess({
          providerUserId: req.user?.id,
          schoolOrganizationId: schoolOrgId
        });
        if (hasProviderAccess) return { ok: true, school };
      }

      const hasSupervisorCapability = await isSupervisorActor({ userId: req.user?.id, role, user: req.user });
      if (hasSupervisorCapability) {
        const canSupervisorAccess = await supervisorHasSuperviseeInSchool(req.user?.id, schoolOrgId);
        if (canSupervisorAccess) return { ok: true, school, supervisorLimited: true };
      }
      const canUseAgencyAffiliation = role === 'admin' || role === 'support' || role === 'staff' || role === 'supervisor';
      if (!canUseAgencyAffiliation) return { ok: false, status: 403, message: 'You do not have access to this school organization' };
      const activeAgencyId =
        (await OrganizationAffiliation.getActiveAgencyIdForOrganization(schoolOrgId)) ||
        (await AgencySchool.getActiveAgencyIdForSchool(schoolOrgId)) ||
        null;
      const hasAgency = activeAgencyId
        ? (orgs || []).some((o) => parseInt(o.id, 10) === parseInt(activeAgencyId, 10))
        : false;
      if (!hasAgency) return { ok: false, status: 403, message: 'You do not have access to this school organization' };
    }
  }

  return { ok: true, school };
}

function canManageSchoolDayProviders(req) {
  const role = String(req.user?.role || '').toLowerCase();
  return role === 'school_staff' || role === 'admin' || role === 'support' || role === 'super_admin';
}

function canAddSchoolProviders(req) {
  return ['admin', 'support', 'super_admin'].includes(String(req.user?.role || '').toLowerCase());
}

function canEditSoftSchedule(req, providerUserId) {
  const role = String(req.user?.role || '').toLowerCase();
  if (role === 'school_staff') return true;
  if (role === 'admin' || role === 'support' || role === 'super_admin') return true;
  if (isSelfProviderRole(role)) return parseInt(req.user?.id, 10) === parseInt(providerUserId, 10);
  return false;
}

/** Who can edit roster Assigned Day for a provider at this school. */
function canEditClientAssignedDay(req, providerUserId) {
  const role = String(req.user?.role || '').toLowerCase();
  if (role === 'super_admin' || role === 'admin' || role === 'support' || role === 'staff') return true;
  if (role === 'school_staff') return true;
  if (isSelfProviderRole(role)) {
    return parseInt(req.user?.id, 10) === parseInt(providerUserId, 10);
  }
  return false;
}

async function ensureClientAffiliatedToSchool({ clientId, schoolId }) {
  const sid = parseInt(schoolId, 10);
  const cid = parseInt(clientId, 10);
  try {
    const [rows] = await pool.execute(
      `SELECT 1 AS ok
       FROM client_organization_assignments
       WHERE client_id = ? AND organization_id = ? AND is_active = TRUE
       LIMIT 1`,
      [cid, sid]
    );
    if (rows?.[0]) return { ok: true };
  } catch (e) {
    const msg = String(e?.message || '');
    if (!msg.includes("doesn't exist") && !msg.includes('ER_NO_SUCH_TABLE')) throw e;
  }
  const [legacy] = await pool.execute(
    `SELECT id FROM clients WHERE id = ? AND organization_id = ? LIMIT 1`,
    [cid, sid]
  );
  return legacy?.[0] ? { ok: true } : { ok: false };
}

async function ensureProviderOnSchoolDay({ schoolId, weekday, providerUserId, actorUserId }) {
  const sid = parseInt(schoolId, 10);
  const puid = parseInt(providerUserId, 10);
  const meta = await getProviderSchoolAssignmentMeta({ schoolId: sid, weekday, providerUserId: puid });
  if (!meta) {
    return { ok: false, message: 'Provider is not scheduled (active) for this school/day. Set work hours first.' };
  }
  await pool.execute(
    `INSERT INTO school_day_schedules (school_organization_id, weekday, is_active, created_by_user_id)
     VALUES (?, ?, TRUE, ?)
     ON DUPLICATE KEY UPDATE is_active = TRUE`,
    [sid, weekday, actorUserId || null]
  );
  await pool.execute(
    `INSERT INTO school_day_provider_assignments (school_organization_id, weekday, provider_user_id, is_active, created_by_user_id)
     VALUES (?, ?, ?, TRUE, ?)
     ON DUPLICATE KEY UPDATE is_active = TRUE`,
    [sid, weekday, puid, actorUserId || null]
  );
  return { ok: true, meta };
}

async function loadSoftSlotsOrDefaults({ schoolId, weekday, providerUserId }) {
  const sid = parseInt(schoolId, 10);
  const puid = parseInt(providerUserId, 10);
  const [rows] = await pool.execute(
    `SELECT id, slot_index, start_time, end_time, client_id, note
     FROM soft_schedule_slots
     WHERE school_organization_id = ? AND weekday = ? AND provider_user_id = ?
     ORDER BY slot_index ASC`,
    [sid, weekday, puid]
  );
  if ((rows || []).length > 0) {
    return { persisted: true, slots: rows || [] };
  }
  const meta = await getProviderSchoolAssignmentMeta({ schoolId: sid, weekday, providerUserId: puid });
  const slotCount = meta?.slots_total ? parseInt(meta.slots_total, 10) : 7;
  const startTime = meta?.start_time ? String(meta.start_time) : '08:00:00';
  const endTime = meta?.end_time ? String(meta.end_time) : '15:00:00';
  return { persisted: false, slots: buildDefaultSlots({ slotCount, startTime, endTime }) };
}

async function ensureSupervisorCanAccessProvider({ req, access, providerUserId }) {
  if (!access?.supervisorLimited) return true;
  const selfId = parseInt(req.user?.id, 10);
  const targetId = parseInt(providerUserId, 10);
  // Providers with supervisor privileges must still be able to edit their own schedule/days.
  if (selfId && targetId && selfId === targetId) return true;
  const superviseeIds = await getSupervisorSuperviseeIds(req.user?.id, null);
  return (superviseeIds || []).some((id) => parseInt(id, 10) === targetId);
}

async function ensureProviderAssignedToDay({ schoolId, weekday, providerUserId }) {
  const [rows] = await pool.execute(
    `SELECT id
     FROM school_day_provider_assignments
     WHERE school_organization_id = ? AND weekday = ? AND provider_user_id = ? AND is_active = TRUE
     LIMIT 1`,
    [parseInt(schoolId, 10), String(weekday), parseInt(providerUserId, 10)]
  );
  return rows?.[0]?.id ? { ok: true } : { ok: false };
}

async function getProviderSchoolAssignmentMeta({ schoolId, weekday, providerUserId }) {
  const [rows] = await pool.execute(
    `SELECT slots_total, start_time, end_time
     FROM provider_school_assignments
     WHERE school_organization_id = ? AND day_of_week = ? AND provider_user_id = ? AND is_active = TRUE
     LIMIT 1`,
    [parseInt(schoolId, 10), String(weekday), parseInt(providerUserId, 10)]
  );
  return rows?.[0] || null;
}

function buildDefaultSlots({ slotCount, startTime, endTime }) {
  const count = Math.max(1, Math.min(50, parseInt(slotCount || 0, 10) || 7));
  const startM = timeToMinutes(startTime);
  const endM = timeToMinutes(endTime);
  const hasRange = Number.isFinite(startM) && Number.isFinite(endM) && endM > startM;

  const total = hasRange ? endM - startM : null;
  const per = hasRange ? Math.max(5, Math.floor(total / count)) : null;

  const out = [];
  for (let i = 0; i < count; i++) {
    const slotStart = hasRange ? minutesToTime(startM + per * i) : null;
    const slotEnd = hasRange ? minutesToTime(i === count - 1 ? endM : (startM + per * (i + 1))) : null;
    out.push({
      id: null,
      slot_index: i + 1,
      start_time: slotStart,
      end_time: slotEnd,
      client_id: null,
      note: null,
      is_default: true
    });
  }
  return out;
}

/**
 * Assign-day write-path: when a client is placed on a provider's Soft Schedule, advance
 * school_year/grade once per year and set Status → Scheduled (not Being Seen / Current).
 */
async function promoteClientForAssignedDay({ clientId, actorUserId }) {
  const [rows] = await pool.execute(
    `SELECT c.id, c.agency_id, c.school_year, c.grade, c.client_status_id,
            c.client_type, c.submission_date, c.created_at, c.first_service_at, c.services_started_at,
            c.staff_onboarding_completed_at, c.provider_id, c.status AS workflow_status,
            cs.status_key AS client_status_key
     FROM clients c
     LEFT JOIN client_statuses cs ON cs.id = c.client_status_id
     WHERE c.id = ?
     LIMIT 1`,
    [clientId]
  );
  const client = rows?.[0];
  if (!client) return null;

  const statusKey = String(client.client_status_key || '').toLowerCase();
  const patch = {};

  const currentYearLabel = computeCurrentSchoolYearLabel();
  const yearIsStale = normalizeSchoolYearLabel(client.school_year) !== currentYearLabel;
  if (yearIsStale) {
    patch.school_year = currentYearLabel;
    const bumpedGrade = bumpGradeCanonical(client.grade);
    if (bumpedGrade !== null) patch.grade = bumpedGrade;
  }

  if (Object.keys(patch).length > 0) {
    await Client.update(client.id, patch, actorUserId);
  }

  // Soft Schedule activates the current year — ensure membership exists (does not remove prior years).
  try {
    const { ensureClientSchoolYearMembership } = await import('../services/clientSchoolYear.service.js');
    await ensureClientSchoolYearMembership({
      clientId: client.id,
      agencyId: client.agency_id,
      schoolYear: currentYearLabel,
      grade: patch.grade !== undefined ? patch.grade : client.grade,
      source: 'soft_schedule',
      actorUserId
    });
    if (normalizeSchoolYearLabel(client.school_year) && yearIsStale) {
      await ensureClientSchoolYearMembership({
        clientId: client.id,
        agencyId: client.agency_id,
        schoolYear: client.school_year,
        grade: client.grade,
        source: 'soft_schedule_prior',
        actorUserId
      });
    }
  } catch (e) {
    console.warn('[softSchedule] ensure school year membership failed', e?.message || e);
  }

  const schoolYear = computeCurrentSchoolYearLabel();
  const [fallDispRows] = await pool.execute(
    `SELECT fall_outcome, fall_completed_at, fall_remove_from_assignment, agency_cleared_at, agency_clearance_json
     FROM client_year_dispositions
     WHERE client_id = ? AND school_year = ?
     LIMIT 1`,
    [client.id, schoolYear]
  );
  const { needsFallReassignmentClearance } = await import('../utils/fallReadiness.js');
  if (needsFallReassignmentClearance({ client, disposition: fallDispRows?.[0] || null })) {
    const { setClientLifecycleStatus, LIFECYCLE_STATUS_KEYS } = await import('../services/clientLifecycleStatus.service.js');
    await setClientLifecycleStatus({
      clientId: client.id,
      statusKey: LIFECYCLE_STATUS_KEYS.CONFIRMATION_PENDING,
      actorUserId,
      note: 'Assigned day — fall reassignment clearance still needed'
    });
    return {
      school_year: patch.school_year || client.school_year || null,
      grade: patch.grade !== undefined ? patch.grade : (client.grade || null),
      client_status_key: 'confirmation_pending',
      doc_compliance_ok: null,
      doc_status_missing: [],
      year_advanced: yearIsStale
    };
  }

  const { reconcileSchoolClientStatus } = await import('../services/clientLifecycleStatus.service.js');
  const lifecycle = await reconcileSchoolClientStatus({
    clientId: client.id,
    actorUserId,
    note: 'Assigned day — provider + weekday reassigned'
  });

  return {
    school_year: patch.school_year || client.school_year || null,
    grade: patch.grade !== undefined ? patch.grade : (client.grade || null),
    client_status_key: lifecycle?.statusKey || statusKey || null,
    doc_compliance_ok: null,
    doc_status_missing: [],
    year_advanced: yearIsStale
  };
}

/**
 * Un-assign-day write-path: when a client's last weekday is removed, demote
 * Scheduled/Being Seen/Ready to Schedule → Needs Day Assignment.
 */
async function demoteClientToPendingIfNoActiveDay({ clientId, actorUserId }) {
  const { demoteClientWhenUnscheduled } = await import('../services/clientLifecycleStatus.service.js');
  const result = await demoteClientWhenUnscheduled({ clientId, actorUserId });
  if (!result) return null;
  return { client_status_key: result.statusKey || 'needs_day_assignment' };
}

/**
 * After removing a client's last weekday for a provider, keep the provider assignment
 * on file with service_day NULL so roster/profile still show the provider.
 */
async function ensureProviderAssignmentWithoutDay(
  connection,
  { clientId, schoolId, providerUserId, actorUserId }
) {
  const [remaining] = await connection.execute(
    `SELECT id
     FROM client_provider_assignments
     WHERE client_id = ? AND organization_id = ? AND provider_user_id = ?
       AND is_active = TRUE AND service_day IS NOT NULL
     LIMIT 1`,
    [clientId, schoolId, providerUserId]
  );
  if (remaining?.length) return;

  const [nullRows] = await connection.execute(
    `SELECT id, is_active
     FROM client_provider_assignments
     WHERE client_id = ? AND organization_id = ? AND provider_user_id = ?
       AND service_day IS NULL
     ORDER BY is_active DESC, id DESC
     LIMIT 1
     FOR UPDATE`,
    [clientId, schoolId, providerUserId]
  );
  const nullRow = nullRows?.[0] || null;
  if (nullRow?.id) {
    const active = nullRow.is_active === true || nullRow.is_active === 1 || nullRow.is_active === '1';
    if (!active) {
      await connection.execute(
        `UPDATE client_provider_assignments
         SET is_active = TRUE, updated_by_user_id = ?, updated_at = CURRENT_TIMESTAMP
         WHERE id = ?`,
        [actorUserId, nullRow.id]
      );
    }
  } else {
    await connection.execute(
      `INSERT INTO client_provider_assignments
        (client_id, organization_id, provider_user_id, service_day, is_active, created_by_user_id, updated_by_user_id)
       VALUES (?, ?, ?, NULL, TRUE, ?, ?)`,
      [clientId, schoolId, providerUserId, actorUserId, actorUserId]
    );
  }

  try {
    await connection.execute(
      `UPDATE clients
       SET provider_id = ?, service_day = NULL, updated_by_user_id = ?, last_activity_at = CURRENT_TIMESTAMP
       WHERE id = ?`,
      [providerUserId, actorUserId, clientId]
    );
  } catch {
    // ignore legacy column drift
  }
}

export const listSchoolDays = async (req, res, next) => {
  try {
    const { schoolId } = req.params;
    const access = await ensureSchoolAccess(req, schoolId);
    if (!access.ok) return res.status(access.status).json({ error: { message: access.message } });

    const [dayRows] = await pool.execute(
      `SELECT weekday, is_active
       FROM school_day_schedules
       WHERE school_organization_id = ?`,
      [parseInt(schoolId, 10)]
    );
    const dayMap = new Map((dayRows || []).map((r) => [String(r.weekday), !!r.is_active]));

    // Count only providers still affiliated with the school organization.
    const [provRows] = await pool.execute(
      `SELECT a.weekday, COUNT(*) AS provider_count
       FROM school_day_provider_assignments a
       JOIN user_agencies ua
         ON ua.user_id = a.provider_user_id
        AND ua.agency_id = a.school_organization_id
       WHERE a.school_organization_id = ? AND a.is_active = TRUE
       GROUP BY a.weekday`,
      [parseInt(schoolId, 10)]
    );
    const provMap = new Map((provRows || []).map((r) => [String(r.weekday), Number(r.provider_count || 0)]));

    const out = allowedDays.map((weekday) => ({
      weekday,
      is_active: dayMap.get(weekday) || false,
      has_providers: (provMap.get(weekday) || 0) > 0
    }));
    res.json(out);
  } catch (e) {
    next(e);
  }
};

export const upsertSchoolDay = async (req, res, next) => {
  try {
    const { schoolId, weekday: weekdayParam } = req.params;
    const access = await ensureSchoolAccess(req, schoolId);
    if (!access.ok) return res.status(access.status).json({ error: { message: access.message } });

    if (!canManageSchoolDayProviders(req)) {
      return res.status(403).json({ error: { message: 'Only school staff or admin/support can add days.' } });
    }

    const weekday = normalizeDay(weekdayParam);
    if (!weekday) return res.status(400).json({ error: { message: `Invalid weekday (allowed: ${allowedDays.join(', ')})` } });

    await pool.execute(
      `INSERT INTO school_day_schedules (school_organization_id, weekday, is_active, created_by_user_id)
       VALUES (?, ?, TRUE, ?)
       ON DUPLICATE KEY UPDATE is_active = TRUE`,
      [parseInt(schoolId, 10), weekday, req.user.id]
    );

    const [rows] = await pool.execute(
      `SELECT * FROM school_day_schedules WHERE school_organization_id = ? AND weekday = ? LIMIT 1`,
      [parseInt(schoolId, 10), weekday]
    );
    res.status(201).json(rows?.[0] || { school_organization_id: parseInt(schoolId, 10), weekday, is_active: true });
  } catch (e) {
    next(e);
  }
};

export const listDayProviders = async (req, res, next) => {
  try {
    const { schoolId, weekday: weekdayParam } = req.params;
    const access = await ensureSchoolAccess(req, schoolId);
    if (!access.ok) return res.status(access.status).json({ error: { message: access.message } });

    const weekday = normalizeDay(weekdayParam);
    if (!weekday) return res.status(400).json({ error: { message: `Invalid weekday (allowed: ${allowedDays.join(', ')})` } });

    // Providers can see who else works this day (hours + slot counts).
    // Caseload and soft schedules stay restricted to self via other endpoints.
    let providerOnlyUserId = null;
    if (access.supervisorLimited) {
      const superviseeIds = await getSupervisorSuperviseeIds(req.user?.id, null);
      if ((superviseeIds || []).length === 0) return res.json([]);
      providerOnlyUserId = null;
    }

    const [rows] = await pool.execute(
      `SELECT a.id AS day_provider_assignment_id,
              a.provider_user_id,
              u.first_name,
              u.last_name,
              u.email,
              psa.slots_total,
              psa.slots_available,
              psa.start_time,
              psa.end_time
       FROM school_day_provider_assignments a
       JOIN user_agencies ua
         ON ua.user_id = a.provider_user_id
        AND ua.agency_id = a.school_organization_id
       JOIN users u ON u.id = a.provider_user_id
       LEFT JOIN provider_school_assignments psa
         ON psa.school_organization_id = a.school_organization_id
        AND psa.provider_user_id = a.provider_user_id
        AND psa.day_of_week COLLATE utf8mb4_unicode_ci = a.weekday COLLATE utf8mb4_unicode_ci
        AND psa.is_active = TRUE
       WHERE a.school_organization_id = ? AND a.weekday = ? COLLATE utf8mb4_unicode_ci AND a.is_active = TRUE
         AND (? IS NULL OR a.provider_user_id = ?)
       ORDER BY COALESCE(psa.start_time, '23:59:59') ASC, u.last_name ASC, u.first_name ASC`,
      [parseInt(schoolId, 10), weekday, providerOnlyUserId, providerOnlyUserId]
    );

    // School places are assigned weekdays, including clients without an old
    // timed grid row. A canceled appointment does not release that assignment.
    const providerIds = (rows || []).map((r) => parseInt(r.provider_user_id, 10)).filter(Boolean);
    const filledByProvider = new Map();
    if (providerIds.length > 0) {
      try {
        const placeholders = providerIds.map(() => '?').join(',');
        const [cntRows] = await pool.execute(
          `SELECT s.provider_user_id, COUNT(DISTINCT s.client_id) AS cnt
           FROM (
             SELECT school_organization_id,provider_user_id,weekday COLLATE utf8mb4_unicode_ci AS weekday,client_id FROM soft_schedule_slots
             UNION
             SELECT organization_id,provider_user_id,service_day COLLATE utf8mb4_unicode_ci,client_id FROM client_provider_assignments WHERE is_active=TRUE AND service_day IS NOT NULL
           ) s
           WHERE s.school_organization_id = ?
             AND s.weekday = ?
             AND s.provider_user_id IN (${placeholders})
             AND s.client_id IS NOT NULL
             AND s.client_id > 0
           GROUP BY s.provider_user_id`,
          [parseInt(schoolId, 10), weekday, ...providerIds]
        );
        for (const r of cntRows || []) filledByProvider.set(Number(r.provider_user_id), Number(r.cnt || 0));
      } catch (e) {
        const msg = String(e?.message || '');
        const missing = msg.includes("doesn't exist") || msg.includes('ER_NO_SUCH_TABLE');
        if (!missing) throw e;
      }
    }

    let out = (rows || []).map((r) => {
      const used = filledByProvider.get(Number(r.provider_user_id)) || 0;
      const total = r.slots_total === null || r.slots_total === undefined ? null : Number(r.slots_total);
      const availCalc = total === null || !Number.isFinite(total) ? null : Math.max(0, total - used);
      return {
        ...r,
        slots_used: used,
        slots_available_calculated: availCalc,
        profile_photo_url: null
      };
    });
    if (access.supervisorLimited) {
      const superviseeIds = new Set(await getSupervisorSuperviseeIds(req.user?.id, null));
      out = out.filter((r) => superviseeIds.has(Number(r.provider_user_id)));
    }

    // Best-effort: attach provider profile photo URLs if column exists.
    try {
      const providerIds = (out || []).map((r) => parseInt(r.provider_user_id, 10)).filter(Boolean);
      if (providerIds.length > 0) {
        const dbName = process.env.DB_NAME || 'onboarding_stage';
        const [cols] = await pool.execute(
          "SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'users' AND COLUMN_NAME = 'profile_photo_path' LIMIT 1",
          [dbName]
        );
        const hasCol = (cols || []).length > 0;
        if (hasCol) {
          const placeholders = providerIds.map(() => '?').join(',');
          const [pRows] = await pool.execute(`SELECT id, profile_photo_path FROM users WHERE id IN (${placeholders})`, providerIds);
          const byId = new Map((pRows || []).map((x) => [Number(x.id), x.profile_photo_path]));
          for (const obj of out) {
            const stored = byId.get(Number(obj.provider_user_id)) || null;
            obj.profile_photo_url = publicUploadsUrlFromStoredPath(stored);
          }
        }
      }
    } catch {
      // ignore
    }

    res.json(out);
  } catch (e) {
    next(e);
  }
};

export const addProviderToDay = async (req, res, next) => {
  try {
    const { schoolId, weekday: weekdayParam } = req.params;
    const access = await ensureSchoolAccess(req, schoolId);
    if (!access.ok) return res.status(access.status).json({ error: { message: access.message } });

    if (!canAddSchoolProviders(req)) {
      return res.status(403).json({ error: { message: 'Only admin, superadmin, or support can add providers to a day.' } });
    }

    const weekday = normalizeDay(weekdayParam);
    if (!weekday) return res.status(400).json({ error: { message: `Invalid weekday (allowed: ${allowedDays.join(', ')})` } });

    const providerUserId = parseInt(req.body?.providerUserId, 10);
    if (!providerUserId) return res.status(400).json({ error: { message: 'providerUserId is required' } });

    // Ensure provider is affiliated with this school org.
    const orgs = await User.getAgencies(providerUserId);
    const affiliated = (orgs || []).some((o) => parseInt(o.id, 10) === parseInt(schoolId, 10));
    if (!affiliated) {
      return res.status(400).json({ error: { message: 'Provider is not affiliated with this school organization' } });
    }

    // Ensure provider has an active provider_school_assignment for that day (they set their own work schedule).
    const meta = await getProviderSchoolAssignmentMeta({ schoolId, weekday, providerUserId });
    if (!meta) {
      return res.status(409).json({ error: { message: 'Provider is not scheduled (active) for this school/day. Provider/admin must set work hours first.' } });
    }

    // Ensure the day exists (best-effort) so the day can be considered “added”.
    await pool.execute(
      `INSERT INTO school_day_schedules (school_organization_id, weekday, is_active, created_by_user_id)
       VALUES (?, ?, TRUE, ?)
       ON DUPLICATE KEY UPDATE is_active = TRUE`,
      [parseInt(schoolId, 10), weekday, req.user.id]
    );

    await pool.execute(
      `INSERT INTO school_day_provider_assignments (school_organization_id, weekday, provider_user_id, is_active, created_by_user_id)
       VALUES (?, ?, ?, TRUE, ?)
       ON DUPLICATE KEY UPDATE is_active = TRUE`,
      [parseInt(schoolId, 10), weekday, providerUserId, req.user.id]
    );

    const [rows] = await pool.execute(
      `SELECT id AS day_provider_assignment_id, school_organization_id, weekday, provider_user_id, is_active
       FROM school_day_provider_assignments
       WHERE school_organization_id = ? AND weekday = ? AND provider_user_id = ?
       LIMIT 1`,
      [parseInt(schoolId, 10), weekday, providerUserId]
    );
    res.status(201).json(rows?.[0] || null);
  } catch (e) {
    next(e);
  }
};

export const getSoftScheduleSlots = async (req, res, next) => {
  try {
    const { schoolId, weekday: weekdayParam, providerId } = req.params;
    const access = await ensureSchoolAccess(req, schoolId);
    if (!access.ok) return res.status(access.status).json({ error: { message: access.message } });

    const weekday = normalizeDay(weekdayParam);
    if (!weekday) return res.status(400).json({ error: { message: `Invalid weekday (allowed: ${allowedDays.join(', ')})` } });

    const providerUserId = parseInt(providerId, 10);
    if (!providerUserId) return res.status(400).json({ error: { message: 'Invalid providerId' } });
    const role = String(req.user?.role || '').toLowerCase();
    if (isSelfProviderRole(role) && parseInt(req.user?.id, 10) !== providerUserId) {
      return res.status(403).json({ error: { message: 'Providers can only view their own soft schedule' } });
    }
    const providerAllowed = await ensureSupervisorCanAccessProvider({ req, access, providerUserId });
    if (!providerAllowed) return res.status(403).json({ error: { message: 'Access denied' } });

    const assigned = await ensureProviderAssignedToDay({ schoolId, weekday, providerUserId });
    if (!assigned.ok) {
      return res.status(404).json({ error: { message: 'Provider is not added to this school/day yet.' } });
    }

    const [rows] = await pool.execute(
      `SELECT id, slot_index, start_time, end_time, client_id, note
       FROM soft_schedule_slots
       WHERE school_organization_id = ? AND weekday = ? AND provider_user_id = ?
       ORDER BY slot_index ASC`,
      [parseInt(schoolId, 10), weekday, providerUserId]
    );

    if ((rows || []).length > 0) {
      return res.json({ persisted: true, slots: await annotateSchoolSlotLinks({schoolId,providerId:providerUserId,slots:rows||[]}) });
    }

    const meta = await getProviderSchoolAssignmentMeta({ schoolId, weekday, providerUserId });
    const slotCount = meta?.slots_total ? parseInt(meta.slots_total, 10) : 7;
    const startTime = meta?.start_time ? String(meta.start_time) : '08:00:00';
    const endTime = meta?.end_time ? String(meta.end_time) : '15:00:00';

    const slots = buildDefaultSlots({ slotCount, startTime, endTime });
    return res.json({ persisted: false, slots });
  } catch (e) {
    next(e);
  }
};

export const putSoftScheduleSlots = async (req, res, next) => {
  const connection = await pool.getConnection();
  try {
    const { schoolId, weekday: weekdayParam, providerId } = req.params;
    const access = await ensureSchoolAccess(req, schoolId);
    if (!access.ok) return res.status(access.status).json({ error: { message: access.message } });

    const weekday = normalizeDay(weekdayParam);
    if (!weekday) return res.status(400).json({ error: { message: `Invalid weekday (allowed: ${allowedDays.join(', ')})` } });

    const providerUserId = parseInt(providerId, 10);
    if (!providerUserId) return res.status(400).json({ error: { message: 'Invalid providerId' } });

    if (!canEditSoftSchedule(req, providerUserId)) {
      return res.status(403).json({ error: { message: 'Access denied' } });
    }

    const assigned = await ensureProviderAssignedToDay({ schoolId, weekday, providerUserId });
    if (!assigned.ok) {
      return res.status(404).json({ error: { message: 'Provider is not added to this school/day yet.' } });
    }

    const slotsInput = Array.isArray(req.body?.slots) ? req.body.slots : (Array.isArray(req.body) ? req.body : []);
    if (!Array.isArray(slotsInput)) return res.status(400).json({ error: { message: 'slots must be an array' } });
    if (slotsInput.length === 0) return res.status(400).json({ error: { message: 'At least one slot is required' } });
    if (slotsInput.length > 50) return res.status(400).json({ error: { message: 'Too many slots (max 50)' } });

    // Validate + collect client IDs for eligibility checks.
    const requestedClientIds = [];
    const normalizedSlots = slotsInput.map((s) => {
      const id = s?.id ? parseInt(s.id, 10) : null;
      const startTime = normalizeTime(s?.start_time ?? s?.startTime ?? null);
      const endTime = normalizeTime(s?.end_time ?? s?.endTime ?? null);
      const note = s?.note === undefined ? null : (s.note === null ? null : String(s.note));
      const clientId = s?.client_id !== undefined ? (s.client_id === null || s.client_id === '' ? null : parseInt(s.client_id, 10))
        : (s?.clientId === null || s?.clientId === '' || s?.clientId === undefined ? null : parseInt(s.clientId, 10));

      if ((startTime && !endTime) || (!startTime && endTime)) {
        throw Object.assign(new Error('Both start_time and end_time are required when setting times.'), { status: 400 });
      }
      if (clientId) requestedClientIds.push(clientId);

      return { id, start_time: startTime, end_time: endTime, note, client_id: clientId };
    });

    // Client eligibility: client must belong to this school AND be assigned to this provider/day.
    if (requestedClientIds.length > 0) {
      const unique = Array.from(new Set(requestedClientIds.map((x) => parseInt(x, 10)).filter(Boolean)));
      const placeholders = unique.map(() => '?').join(',');
      const sid = parseInt(schoolId, 10);
      const puid = parseInt(providerUserId, 10);
      const [cpaRows] = await connection.execute(
        `SELECT cpa.client_id AS id
         FROM client_provider_assignments cpa
         JOIN client_organization_assignments coa
           ON coa.client_id = cpa.client_id
          AND coa.organization_id = cpa.organization_id
          AND coa.is_active = TRUE
         WHERE cpa.client_id IN (${placeholders})
           AND cpa.organization_id = ?
           AND cpa.provider_user_id = ?
           AND cpa.service_day = ?
           AND cpa.is_active = TRUE`,
        [...unique, sid, puid, weekday]
      );
      const allowedByCpa = new Set((cpaRows || []).map((r) => Number(r.id)));
      const [legacyRows] = await connection.execute(
        `SELECT id, organization_id, provider_id, service_day
         FROM clients
         WHERE id IN (${placeholders})`,
        unique
      );
      const legacyById = new Map((legacyRows || []).map((r) => [Number(r.id), r]));
      for (const cid of unique) {
        if (allowedByCpa.has(Number(cid))) continue;
        const c = legacyById.get(Number(cid));
        if (!c) throw Object.assign(new Error('Client not found'), { status: 404 });
        if (parseInt(c.organization_id, 10) !== sid) {
          throw Object.assign(new Error('Client does not belong to this school organization'), { status: 400 });
        }
        if (parseInt(c.provider_id || 0, 10) !== puid || String(c.service_day || '') !== String(weekday)) {
          throw Object.assign(new Error('Client is not assigned to this provider/day. Admin/support/provider must assign first.'), { status: 409 });
        }
      }
    }

    await connection.beginTransaction();

    const [existingRows] = await connection.execute(
      `SELECT id
       FROM soft_schedule_slots
       WHERE school_organization_id = ? AND weekday = ? AND provider_user_id = ?
       FOR UPDATE`,
      [parseInt(schoolId, 10), weekday, providerUserId]
    );
    const existingIds = new Set((existingRows || []).map((r) => Number(r.id)));
    const keptIds = new Set();
    // The shared source-slot lock serializes this check with new appointment links.
    try {
      await assertLinkedSchoolSlotPlanningEdits({schoolId,providerId:providerUserId,weekday,slots:normalizedSlots,db:connection});
    } catch(error) {
      if(error.code!=='ER_NO_SUCH_TABLE' || !/school_schedule_appointment_links/.test(error.message||'')) throw error;
    }
    // Free the unique slot indexes inside this transaction before applying the
    // complete reviewed order, including hidden linked booking placeholders.
    await connection.execute(`UPDATE soft_schedule_slots SET slot_index=slot_index+10000 WHERE school_organization_id=? AND weekday=? AND provider_user_id=?`,
      [parseInt(schoolId,10),weekday,providerUserId]);

    for (let i = 0; i < normalizedSlots.length; i++) {
      const slot = normalizedSlots[i];
      const slotIndex = i + 1;
      const isExisting = slot.id && existingIds.has(Number(slot.id));

      if (isExisting) {
        await connection.execute(
          `UPDATE soft_schedule_slots
           SET slot_index = ?, start_time = ?, end_time = ?, client_id = ?, note = ?, updated_by_user_id = ?
           WHERE id = ?`,
          [slotIndex, slot.start_time, slot.end_time, slot.client_id, slot.note, req.user.id, slot.id]
        );
        keptIds.add(Number(slot.id));
      } else {
        const [ins] = await connection.execute(
          `INSERT INTO soft_schedule_slots
            (school_organization_id, weekday, provider_user_id, slot_index, start_time, end_time, client_id, note, created_by_user_id, updated_by_user_id)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            parseInt(schoolId, 10),
            weekday,
            providerUserId,
            slotIndex,
            slot.start_time,
            slot.end_time,
            slot.client_id,
            slot.note,
            req.user.id,
            req.user.id
          ]
        );
        keptIds.add(Number(ins.insertId));
      }
    }

    const toDelete = Array.from(existingIds).filter((id) => !keptIds.has(id));
    if (toDelete.length > 0) {
      const placeholders = toDelete.map(() => '?').join(',');
      await connection.execute(
        `DELETE FROM soft_schedule_slots WHERE school_organization_id = ? AND weekday = ? AND provider_user_id = ? AND id IN (${placeholders})`,
        [parseInt(schoolId, 10), weekday, providerUserId, ...toDelete]
      );
    }

    await connection.commit();

    const [rows] = await pool.execute(
      `SELECT id, slot_index, start_time, end_time, client_id, note
       FROM soft_schedule_slots
       WHERE school_organization_id = ? AND weekday = ? AND provider_user_id = ?
       ORDER BY slot_index ASC`,
      [parseInt(schoolId, 10), weekday, providerUserId]
    );
    res.json({ persisted: true, slots: await annotateSchoolSlotLinks({schoolId,providerId:providerUserId,slots:rows||[]}) });
  } catch (e) {
    try {
      await connection.rollback();
    } catch {
      // ignore
    }
    const status = e?.status || null;
    if (status) return res.status(status).json({ error: { message: e.message } });
    next(e);
  } finally {
    connection.release();
  }
};

export const moveSoftScheduleSlot = async (req, res, next) => {
  const connection = await pool.getConnection();
  try {
    const { schoolId, weekday: weekdayParam, providerId, slotId } = req.params;
    const access = await ensureSchoolAccess(req, schoolId);
    if (!access.ok) return res.status(access.status).json({ error: { message: access.message } });

    const weekday = normalizeDay(weekdayParam);
    if (!weekday) return res.status(400).json({ error: { message: `Invalid weekday (allowed: ${allowedDays.join(', ')})` } });

    const providerUserId = parseInt(providerId, 10);
    const id = parseInt(slotId, 10);
    if (!providerUserId || !id) return res.status(400).json({ error: { message: 'Invalid providerId or slotId' } });

    if (!canEditSoftSchedule(req, providerUserId)) {
      return res.status(403).json({ error: { message: 'Access denied' } });
    }

    const assigned = await ensureProviderAssignedToDay({ schoolId, weekday, providerUserId });
    if (!assigned.ok) {
      return res.status(404).json({ error: { message: 'Provider is not added to this school/day yet.' } });
    }

    const direction = String(req.body?.direction || '').trim().toLowerCase();
    if (direction !== 'up' && direction !== 'down') {
      return res.status(400).json({ error: { message: 'direction must be up or down' } });
    }

    await connection.beginTransaction();
    const [rows] = await connection.execute(
      `SELECT id, slot_index
       FROM soft_schedule_slots
       WHERE school_organization_id = ? AND weekday = ? AND provider_user_id = ?
       ORDER BY slot_index ASC
       FOR UPDATE`,
      [parseInt(schoolId, 10), weekday, providerUserId]
    );
    const list = rows || [];
    const idx = list.findIndex((r) => Number(r.id) === Number(id));
    if (idx < 0) {
      await connection.rollback();
      return res.status(404).json({ error: { message: 'Slot not found' } });
    }
    const neighborIdx = direction === 'up' ? idx - 1 : idx + 1;
    if (neighborIdx < 0 || neighborIdx >= list.length) {
      await connection.commit();
      const [outRows] = await pool.execute(
        `SELECT id, slot_index, start_time, end_time, client_id, note
         FROM soft_schedule_slots
         WHERE school_organization_id = ? AND weekday = ? AND provider_user_id = ?
         ORDER BY slot_index ASC`,
        [parseInt(schoolId, 10), weekday, providerUserId]
      );
      return res.json({ moved: false, slots: outRows || [] });
    }

    const a = list[idx];
    const b = list[neighborIdx];
    await connection.execute(`UPDATE soft_schedule_slots SET slot_index = slot_index+10000 WHERE id = ?`, [a.id]);
    await connection.execute(`UPDATE soft_schedule_slots SET slot_index = ?, updated_by_user_id = ? WHERE id = ?`, [a.slot_index, req.user.id, b.id]);
    await connection.execute(`UPDATE soft_schedule_slots SET slot_index = ?, updated_by_user_id = ? WHERE id = ?`, [b.slot_index, req.user.id, a.id]);

    await connection.commit();
    const [outRows] = await pool.execute(
      `SELECT id, slot_index, start_time, end_time, client_id, note
       FROM soft_schedule_slots
       WHERE school_organization_id = ? AND weekday = ? AND provider_user_id = ?
       ORDER BY slot_index ASC`,
      [parseInt(schoolId, 10), weekday, providerUserId]
    );
    res.json({ moved: true, slots: outRows || [] });
  } catch (e) {
    try {
      await connection.rollback();
    } catch {
      // ignore
    }
    next(e);
  } finally {
    connection.release();
  }
};

/**
 * School providers with at least one open slot day — used when the client has no
 * provider assignment yet but staff need to pick one in the portal modal.
 */
async function loadCandidateProvidersForSchool(schoolId) {
  const sid = parseInt(schoolId, 10);
  if (!sid) return [];
  try {
    const [rows] = await pool.execute(
      `SELECT psa.provider_user_id, u.first_name, u.last_name,
              psa.day_of_week, psa.slots_available, psa.slots_total,
              psa.start_time, psa.end_time, psa.is_active
       FROM provider_school_assignments psa
       JOIN users u ON u.id = psa.provider_user_id
       JOIN user_agencies ua
         ON ua.user_id = psa.provider_user_id
        AND ua.agency_id = psa.school_organization_id
       WHERE psa.school_organization_id = ?
         AND (psa.is_active = TRUE OR psa.slots_available > 0)
         AND (u.is_archived IS NULL OR u.is_archived = FALSE)
         AND UPPER(COALESCE(u.status, '')) NOT IN ('ARCHIVED', 'INACTIVE_EMPLOYEE', 'PROSPECTIVE')
       ORDER BY u.last_name ASC, u.first_name ASC,
         FIELD(psa.day_of_week, 'Monday','Tuesday','Wednesday','Thursday','Friday')`,
      [sid]
    );
    const byProvider = new Map();
    for (const row of rows || []) {
      const pid = parseInt(row.provider_user_id, 10);
      if (!pid) continue;
      if (!byProvider.has(pid)) {
        byProvider.set(pid, {
          provider_user_id: pid,
          first_name: row.first_name || '',
          last_name: row.last_name || '',
          assigned_days: [],
          work_days: []
        });
      }
      const day = String(row.day_of_week || '');
      if (!day) continue;
      const avail = row.slots_available == null ? null : Number(row.slots_available);
      const active = row.is_active === true || row.is_active === 1;
      if (!active && !(avail > 0)) continue;
      const entry = byProvider.get(pid);
      entry.work_days.push({
        day_of_week: day,
        slots_total: row.slots_total == null ? null : Number(row.slots_total),
        slots_available: avail,
        start_time: row.start_time || null,
        end_time: row.end_time || null,
        assigned: false
      });
    }

    // Affiliated providers with no PSA rows at all.
    const [affRows] = await pool.execute(
      `SELECT DISTINCT u.id AS provider_user_id, u.first_name, u.last_name
       FROM users u
       JOIN user_agencies ua ON ua.user_id = u.id AND ua.agency_id = ?
       WHERE (u.role IN ('provider', 'provider_plus', 'intern', 'intern_plus') OR u.has_provider_access = TRUE)
         AND (u.is_archived IS NULL OR u.is_archived = FALSE)
         AND UPPER(COALESCE(u.status, '')) NOT IN ('ARCHIVED', 'INACTIVE_EMPLOYEE', 'PROSPECTIVE')`,
      [sid]
    );
    for (const row of affRows || []) {
      const pid = parseInt(row.provider_user_id, 10);
      if (!pid || byProvider.has(pid)) continue;
      byProvider.set(pid, {
        provider_user_id: pid,
        first_name: row.first_name || '',
        last_name: row.last_name || '',
        assigned_days: [],
        work_days: []
      });
    }

    return Array.from(byProvider.values());
  } catch (e) {
    const msg = String(e?.message || '');
    if (msg.includes("doesn't exist") || msg.includes('ER_NO_SUCH_TABLE')) return [];
    throw e;
  }
}

function filterWorkDaysForAssignment(workDays, assignedDays, { allowFullDays = false } = {}) {
  const assigned = new Set((assignedDays || []).map((d) => String(d)));
  return (workDays || []).filter((d) => {
    const day = String(d.day_of_week || '');
    if (assigned.has(day)) return true;
    if (allowFullDays) return true;
    const avail = d.slots_available;
    if (avail == null) return false;
    return Number(avail) > 0;
  });
}

/**
 * Context for roster "Assigned Day" editor.
 * Returns every assigned provider for the client (providers only see themselves).
 * GET /api/school-portal/:schoolId/clients/:clientId/day-assignment-context
 * Optional query: providerUserId (legacy focus hint; response still includes all editable providers)
 */
export const getClientDayAssignmentContext = async (req, res, next) => {
  try {
    const schoolId = parseInt(req.params.schoolId, 10);
    const clientId = parseInt(req.params.clientId, 10);
    const focusProviderUserId = parseInt(req.query?.providerUserId || req.query?.provider_user_id, 10) || null;
    if (!schoolId || !clientId) {
      return res.status(400).json({ error: { message: 'schoolId and clientId are required' } });
    }

    const access = await ensureSchoolAccess(req, schoolId);
    if (!access.ok) return res.status(access.status).json({ error: { message: access.message } });

    const affiliated = await ensureClientAffiliatedToSchool({ clientId, schoolId });
    if (!affiliated.ok) {
      return res.status(404).json({ error: { message: 'Client is not affiliated with this school' } });
    }

    let clientStatusKey = '';
    try {
      const [statusRows] = await pool.execute(
        `SELECT cs.status_key
         FROM clients c
         LEFT JOIN client_statuses cs ON cs.id = c.client_status_id
         WHERE c.id = ?
         LIMIT 1`,
        [clientId]
      );
      clientStatusKey = String(statusRows?.[0]?.status_key || '').toLowerCase();
    } catch {
      clientStatusKey = '';
    }
    const allowFullDaysForWaitlist = clientStatusKey === 'waitlist';

    const role = String(req.user?.role || '').toLowerCase();
    const selfProviderId = isSelfProviderRole(role) ? parseInt(req.user?.id, 10) : null;

    // All active provider assignments for this client at this school.
    let assignRows = [];
    try {
      const [rows] = await pool.execute(
        `SELECT cpa.provider_user_id, u.first_name, u.last_name, cpa.service_day
         FROM client_provider_assignments cpa
         JOIN users u ON u.id = cpa.provider_user_id
         WHERE cpa.client_id = ? AND cpa.organization_id = ? AND cpa.is_active = TRUE
         ORDER BY u.last_name ASC, u.first_name ASC, FIELD(cpa.service_day,'Monday','Tuesday','Wednesday','Thursday','Friday')`,
        [clientId, schoolId]
      );
      assignRows = rows || [];
    } catch (e) {
      const msg = String(e?.message || '');
      if (!msg.includes("doesn't exist") && !msg.includes('ER_NO_SUCH_TABLE')) throw e;
      const [legacy] = await pool.execute(
        `SELECT c.provider_id AS provider_user_id, u.first_name, u.last_name, c.service_day
         FROM clients c
         LEFT JOIN users u ON u.id = c.provider_id
         WHERE c.id = ? AND c.provider_id IS NOT NULL
         LIMIT 1`,
        [clientId]
      );
      assignRows = legacy || [];
    }

    const [scheduledRows] = await pool.execute(`
      SELECT s.provider_user_id, u.first_name, u.last_name, s.weekday AS service_day
      FROM soft_schedule_slots s JOIN users u ON u.id=s.provider_user_id
      WHERE s.school_organization_id=? AND s.client_id=?
      UNION
      SELECT l.provider_user_id, u.first_name, u.last_name, l.planning_weekday AS service_day
      FROM school_schedule_appointment_links l
      JOIN appointments a ON a.id=l.appointment_id
      JOIN users u ON u.id=l.provider_user_id
      WHERE l.school_organization_id=? AND l.client_id=? AND a.start_at>=UTC_TIMESTAMP()
        AND a.status IN ('scheduled','confirmed','client_confirmed','checked_in')
    `, [schoolId, clientId, schoolId, clientId]);

    // Group assignment rows by provider.
    const byProvider = new Map();
    for (const row of assignRows) {
      const pid = parseInt(row.provider_user_id, 10);
      if (!pid) continue;
      if (!byProvider.has(pid)) {
        byProvider.set(pid, {
          provider_user_id: pid,
          first_name: row.first_name || '',
          last_name: row.last_name || '',
          assigned_days: []
        });
      }
      const day = row.service_day ? String(row.service_day) : null;
      if (day && allowedDays.includes(day)) {
        const list = byProvider.get(pid).assigned_days;
        if (!list.includes(day)) list.push(day);
      }
    }

    for (const row of scheduledRows) {
      const pid = Number(row.provider_user_id);
      if (!pid || !allowedDays.includes(row.service_day)) continue;
      if (!byProvider.has(pid)) {
        byProvider.set(pid, { provider_user_id: pid, first_name: row.first_name || '', last_name: row.last_name || '', assigned_days: [] });
      }
      const provider = byProvider.get(pid);
      if (!provider.scheduled_days) provider.scheduled_days = [];
      if (!provider.scheduled_days.includes(row.service_day)) provider.scheduled_days.push(row.service_day);
    }

    // If a focus provider was requested but has no assignment row yet, still include them.
    if (focusProviderUserId && !byProvider.has(focusProviderUserId)) {
      const [provRows] = await pool.execute(
        `SELECT id, first_name, last_name FROM users WHERE id = ? LIMIT 1`,
        [focusProviderUserId]
      );
      if (provRows?.[0]) {
        byProvider.set(focusProviderUserId, {
          provider_user_id: focusProviderUserId,
          first_name: provRows[0].first_name || '',
          last_name: provRows[0].last_name || '',
          assigned_days: []
        });
      }
    }

    let providerList = Array.from(byProvider.values());
    // Providers may only edit themselves.
    if (selfProviderId) {
      providerList = providerList.filter((p) => p.provider_user_id === selfProviderId);
    } else if (!providerList.length) {
      providerList = await loadCandidateProvidersForSchool(schoolId);
    }

    const providersOut = [];
    for (const p of providerList) {
      if (!canEditClientAssignedDay(req, p.provider_user_id)) continue;
      const providerAllowed = await ensureSupervisorCanAccessProvider({
        req,
        access,
        providerUserId: p.provider_user_id
      });
      if (!providerAllowed) continue;

      const [workRows] = await pool.execute(
        `SELECT day_of_week, slots_total, slots_available, start_time, end_time
         FROM provider_school_assignments
         WHERE school_organization_id = ? AND provider_user_id = ? AND is_active = TRUE
           AND day_of_week IN (${allowedDays.map(() => '?').join(',')})
         ORDER BY FIELD(day_of_week, ${allowedDays.map(() => '?').join(',')})`,
        [schoolId, p.provider_user_id, ...allowedDays, ...allowedDays]
      );

      const assignedDays = Array.isArray(p.assigned_days) ? p.assigned_days : [];

      let effectiveWorkRows = workRows || [];
      if (!effectiveWorkRows.length && Array.isArray(p.work_days) && p.work_days.length) {
        effectiveWorkRows = p.work_days.map((d) => ({
          day_of_week: String(d.day_of_week),
          slots_total: d.slots_total == null ? null : Number(d.slots_total),
          slots_available: d.slots_available == null ? null : Number(d.slots_available),
          start_time: d.start_time || null,
          end_time: d.end_time || null
        }));
      }

      // Fallback: if provider_school_assignments has no active rows for this provider at this
      // school (e.g. rows became inactive after a year rollover, or were never created for a
      // provider who just took over clients), synthesise work-day entries so they can still
      // complete the continuation checklist.  Try two sources in order:
      //   1. Days from active client_provider_assignments at this school (most specific)
      //   2. Days from inactive provider_school_assignments (reflects confirmed prior schedule)
      if (!effectiveWorkRows.length) {
        const [cpaFallback] = await pool.execute(
          `SELECT DISTINCT cpa.service_day AS day_of_week
           FROM client_provider_assignments cpa
           WHERE cpa.organization_id = ?
             AND cpa.provider_user_id = ?
             AND cpa.is_active = TRUE
             AND cpa.service_day IS NOT NULL
             AND cpa.service_day IN (${allowedDays.map(() => '?').join(',')})`,
          [schoolId, p.provider_user_id, ...allowedDays]
        );
        if (cpaFallback && cpaFallback.length) {
          effectiveWorkRows = cpaFallback.map((r) => ({
            day_of_week: String(r.day_of_week),
            slots_total: null,
            slots_available: null,
            start_time: null,
            end_time: null
          }));
        }
      }

      if (!effectiveWorkRows.length) {
        // Last resort: inactive provider_school_assignments rows (schedule confirmed for prior
        // year but not yet reactivated).  Return them so the provider isn't completely blocked.
        const [psaInactive] = await pool.execute(
          `SELECT day_of_week, slots_total, slots_available, start_time, end_time
           FROM provider_school_assignments
           WHERE school_organization_id = ? AND provider_user_id = ?
             AND day_of_week IN (${allowedDays.map(() => '?').join(',')})
           ORDER BY FIELD(day_of_week, ${allowedDays.map(() => '?').join(',')})`,
          [schoolId, p.provider_user_id, ...allowedDays, ...allowedDays]
        );
        effectiveWorkRows = psaInactive || [];
      }

      const workRowsByDay = new Map(effectiveWorkRows.map(row => [String(row.day_of_week), row]));
      for (const day of assignedDays) {
        if (!workRowsByDay.has(day)) workRowsByDay.set(day, { day_of_week: day });
      }
      const workDays = filterWorkDaysForAssignment(
        allowedDays.filter(day => workRowsByDay.has(day)).map(day => workRowsByDay.get(day)).map((r) => ({
          day_of_week: String(r.day_of_week),
          slots_total: r.slots_total == null ? null : Number(r.slots_total),
          slots_available: r.slots_available == null ? null : Number(r.slots_available),
          start_time: r.start_time || null,
          end_time: r.end_time || null,
          assigned: assignedDays.includes(String(r.day_of_week))
        })),
        assignedDays,
        { allowFullDays: allowFullDaysForWaitlist }
      );

      if (!workDays.length && !assignedDays.length && !p.scheduled_days?.length) continue;

      providersOut.push({
        provider_user_id: p.provider_user_id,
        first_name: p.first_name,
        last_name: p.last_name,
        work_days: workDays,
        assigned_days: assignedDays,
        scheduled_days: allowedDays.filter(day => p.scheduled_days?.includes(day))
      });
    }

    if (!providersOut.length) {
      return res.json({
        client_id: clientId,
        school_organization_id: schoolId,
        providers: [],
        provider: null,
        work_days: [],
        assigned_days: []
      });
    }

    // Backward-compatible single-provider fields (first / focused provider).
    const primary =
      (focusProviderUserId && providersOut.find((p) => p.provider_user_id === focusProviderUserId)) ||
      providersOut[0];

    res.json({
      client_id: clientId,
      school_organization_id: schoolId,
      providers: providersOut,
      provider: {
        provider_user_id: primary.provider_user_id,
        first_name: primary.first_name || '',
        last_name: primary.last_name || ''
      },
      work_days: primary.work_days,
      assigned_days: primary.assigned_days
    });
  } catch (e) {
    next(e);
  }
};

/**
 * Toggle a client's assigned service day for a provider (slot-safe).
 * When assigning, also ensures the provider appears on that school day and returns soft-schedule open slots.
 * POST /api/school-portal/:schoolId/clients/:clientId/assigned-day
 * body: { providerUserId, serviceDay, assigned: true|false }
 */
export const setClientAssignedDay = async (req, res, next) => {
  const connection = await pool.getConnection();
  try {
    const schoolId = parseInt(req.params.schoolId, 10);
    const clientId = parseInt(req.params.clientId, 10);
    const providerUserId = parseInt(req.body?.providerUserId ?? req.body?.provider_user_id, 10);
    const serviceDay = normalizeDay(req.body?.serviceDay ?? req.body?.service_day);
    const assigned =
      req.body?.assigned === true ||
      req.body?.assigned === 1 ||
      req.body?.assigned === '1' ||
      req.body?.assigned === 'true';

    if (!schoolId || !clientId || !providerUserId || !serviceDay) {
      return res.status(400).json({
        error: { message: 'schoolId, clientId, providerUserId, and a valid serviceDay are required' }
      });
    }

    const access = await ensureSchoolAccess(req, schoolId);
    if (!access.ok) {
      return res.status(access.status).json({ error: { message: access.message } });
    }
    if (!canEditClientAssignedDay(req, providerUserId)) {
      return res.status(403).json({ error: { message: 'Access denied' } });
    }
    const providerAllowed = await ensureSupervisorCanAccessProvider({ req, access, providerUserId });
    if (!providerAllowed) {
      return res.status(403).json({ error: { message: 'Access denied' } });
    }

    const affiliated = await ensureClientAffiliatedToSchool({ clientId, schoolId });
    if (!affiliated.ok) {
      return res.status(404).json({ error: { message: 'Client is not affiliated with this school' } });
    }

    const actorUserId = req.user?.id || null;

    let clientStatusKey = '';
    try {
      const [statusRows] = await connection.execute(
        `SELECT cs.status_key
         FROM clients c
         LEFT JOIN client_statuses cs ON cs.id = c.client_status_id
         WHERE c.id = ?
         LIMIT 1`,
        [clientId]
      );
      clientStatusKey = String(statusRows?.[0]?.status_key || '').toLowerCase();
    } catch {
      clientStatusKey = '';
    }
    const consumesSlot = clientStatusConsumesProviderSlot(clientStatusKey);

    if (assigned) {
      const onDay = await ensureProviderOnSchoolDay({
        schoolId,
        weekday: serviceDay,
        providerUserId,
        actorUserId
      });
      if (!onDay.ok) {
        return res.status(409).json({ error: { message: onDay.message } });
      }
    }

    await connection.beginTransaction();

    // Unique key is (client, org, provider, service_day) and does NOT include is_active.
    // So previously deactivated rows still block INSERT — look up any matching row.
    let existing = null;
    try {
      const [rows] = await connection.execute(
        `SELECT id, service_day, is_active
         FROM client_provider_assignments
         WHERE client_id = ? AND organization_id = ? AND provider_user_id = ?
           AND service_day = ?
         ORDER BY is_active DESC, id DESC
         LIMIT 1
         FOR UPDATE`,
        [clientId, schoolId, providerUserId, serviceDay]
      );
      existing = rows?.[0] || null;
    } catch (e) {
      const msg = String(e?.message || '');
      if (!msg.includes("doesn't exist") && !msg.includes('ER_NO_SUCH_TABLE')) throw e;
    }

    const existingActive = existing && (existing.is_active === true || existing.is_active === 1 || existing.is_active === '1');

    if (assigned) {
      const { assertNewProviderCoverageAdmission } = await import('../services/clientCoverageAdmission.service.js');
      await assertNewProviderCoverageAdmission(clientId, providerUserId, { db: connection });
      if (existingActive) {
        // Idempotent: already assigned to this day.
      } else if (existing?.id) {
        // Reactivate a previously deactivated day row (avoids uniq_client_org_provider_day clash).
        if (consumesSlot) {
          const take = await adjustProviderSlots(connection, {
            providerUserId,
            schoolId,
            dayOfWeek: serviceDay,
            delta: -1,
            allowNegative: false
          });
          if (!take.ok) {
            await connection.rollback();
            return res.status(400).json({ error: { message: take.reason || 'No slots remaining for that day' } });
          }
        }
        await connection.execute(
          `UPDATE client_provider_assignments
           SET is_active = TRUE, updated_by_user_id = ?, updated_at = CURRENT_TIMESTAMP
           WHERE id = ?`,
          [actorUserId, existing.id]
        );
      } else {
        // Prefer converting a single Unknown/null-day row into this weekday.
        let nullDayRow = null;
        try {
          const [nullRows] = await connection.execute(
            `SELECT id, service_day
             FROM client_provider_assignments
             WHERE client_id = ? AND organization_id = ? AND provider_user_id = ?
               AND is_active = TRUE AND service_day IS NULL
             LIMIT 1
             FOR UPDATE`,
            [clientId, schoolId, providerUserId]
          );
          nullDayRow = nullRows?.[0] || null;
        } catch {
          nullDayRow = null;
        }

        const take = consumesSlot
          ? await adjustProviderSlots(connection, {
            providerUserId,
            schoolId,
            dayOfWeek: serviceDay,
            delta: -1,
            allowNegative: false
          })
          : { ok: true };
        if (!take.ok) {
          await connection.rollback();
          return res.status(400).json({ error: { message: take.reason || 'No slots remaining for that day' } });
        }

        if (nullDayRow?.id) {
          await connection.execute(
            `UPDATE client_provider_assignments
             SET service_day = ?, updated_by_user_id = ?, updated_at = CURRENT_TIMESTAMP
             WHERE id = ?`,
            [serviceDay, actorUserId, nullDayRow.id]
          );
        } else {
          await connection.execute(
            `INSERT INTO client_provider_assignments
              (client_id, organization_id, provider_user_id, service_day, is_active, created_by_user_id, updated_by_user_id)
             VALUES (?, ?, ?, ?, TRUE, ?, ?)
             ON DUPLICATE KEY UPDATE
               is_active = TRUE,
               updated_by_user_id = VALUES(updated_by_user_id),
               updated_at = CURRENT_TIMESTAMP`,
            [clientId, schoolId, providerUserId, serviceDay, actorUserId, actorUserId]
          );
        }
      }

      // Best-effort legacy sync when this is the only active assignment for the client at this org.
      try {
        const [cntRows] = await connection.execute(
          `SELECT COUNT(*) AS cnt
           FROM client_provider_assignments
           WHERE client_id = ? AND organization_id = ? AND is_active = TRUE`,
          [clientId, schoolId]
        );
        if (Number(cntRows?.[0]?.cnt || 0) <= 1) {
          await connection.execute(
            `UPDATE clients
             SET provider_id = ?, service_day = ?, updated_by_user_id = ?, last_activity_at = CURRENT_TIMESTAMP
             WHERE id = ?`,
            [providerUserId, serviceDay, actorUserId, clientId]
          );
        }
      } catch {
        // ignore
      }
    } else if (existingActive && existing?.id) {
      if (consumesSlot) {
        await adjustProviderSlots(connection, {
          providerUserId,
          schoolId,
          dayOfWeek: serviceDay,
          delta: +1
        });
      }
      try {
        await connection.execute(
          `UPDATE soft_schedule_slots
           SET client_id = NULL, updated_by_user_id = ?
           WHERE school_organization_id = ? AND weekday = ? AND provider_user_id = ? AND client_id = ?`,
          [actorUserId, schoolId, serviceDay, providerUserId, clientId]
        );
      } catch {
        // ignore if soft schedule table missing
      }

      // If other weekdays remain for this provider, just deactivate this day.
      // If this is the last weekday, keep the provider assignment as Unknown (service_day NULL).
      const [remainingWeekdays] = await connection.execute(
        `SELECT id
         FROM client_provider_assignments
         WHERE client_id = ? AND organization_id = ? AND provider_user_id = ?
           AND is_active = TRUE AND service_day IS NOT NULL AND id <> ?
         LIMIT 1`,
        [clientId, schoolId, providerUserId, existing.id]
      );

      if (remainingWeekdays?.length) {
        await connection.execute(
          `UPDATE client_provider_assignments
           SET is_active = FALSE, updated_by_user_id = ?, updated_at = CURRENT_TIMESTAMP
           WHERE id = ?`,
          [actorUserId, existing.id]
        );
      } else {
        const [nullRows] = await connection.execute(
          `SELECT id, is_active
           FROM client_provider_assignments
           WHERE client_id = ? AND organization_id = ? AND provider_user_id = ?
             AND service_day IS NULL AND id <> ?
           ORDER BY is_active DESC, id DESC
           LIMIT 1
           FOR UPDATE`,
          [clientId, schoolId, providerUserId, existing.id]
        );
        const nullRow = nullRows?.[0] || null;
        if (nullRow?.id) {
          await connection.execute(
            `UPDATE client_provider_assignments
             SET is_active = FALSE, updated_by_user_id = ?, updated_at = CURRENT_TIMESTAMP
             WHERE id = ?`,
            [actorUserId, existing.id]
          );
          const nullActive =
            nullRow.is_active === true || nullRow.is_active === 1 || nullRow.is_active === '1';
          if (!nullActive) {
            await connection.execute(
              `UPDATE client_provider_assignments
               SET is_active = TRUE, updated_by_user_id = ?, updated_at = CURRENT_TIMESTAMP
               WHERE id = ?`,
              [actorUserId, nullRow.id]
            );
          }
        } else {
          // Convert this weekday row in place → Unknown (keeps provider on roster/profile).
          await connection.execute(
            `UPDATE client_provider_assignments
             SET service_day = NULL, is_active = TRUE, updated_by_user_id = ?, updated_at = CURRENT_TIMESTAMP
             WHERE id = ?`,
            [actorUserId, existing.id]
          );
        }
        try {
          await connection.execute(
            `UPDATE clients
             SET provider_id = ?, service_day = NULL, updated_by_user_id = ?, last_activity_at = CURRENT_TIMESTAMP
             WHERE id = ?`,
            [providerUserId, actorUserId, clientId]
          );
        } catch {
          // ignore legacy column drift
        }
      }

      // Safety net if the in-place path above missed an edge case.
      await ensureProviderAssignmentWithoutDay(connection, {
        clientId,
        schoolId,
        providerUserId,
        actorUserId
      });
    }

    const { queueSchoolClientStatusEmails } = await import('../services/schoolClientStatusEmail.service.js');
    await queueSchoolClientStatusEmails(connection, { clientId, assignmentSchoolId: assigned ? schoolId : null, actorUserId });
    await connection.commit();

    let clientStatusUpdate = null;
    try {
      clientStatusUpdate = assigned
        ? await promoteClientForAssignedDay({ clientId, actorUserId })
        : await demoteClientToPendingIfNoActiveDay({ clientId, actorUserId });
    } catch {
      // Best-effort — never block the day-assignment write on the school-year/compliance rollup.
    }

    try {
      const { syncClientProviderLifecycleTasks } = await import('../services/clientOnboardingTask.service.js');
      await syncClientProviderLifecycleTasks({ clientId, actorUserId });
    } catch {
      // best-effort Tasks Hub sync
    }

    let soft = { persisted: false, slots: [] };
    if (assigned) {
      soft = await loadSoftSlotsOrDefaults({ schoolId, weekday: serviceDay, providerUserId });
    }

    const openSlots = (soft.slots || []).filter((s) => !s.client_id);

    // Refresh assigned days list for UI
    let assignedDays = [];
    try {
      const [aRows] = await pool.execute(
        `SELECT service_day
         FROM client_provider_assignments
         WHERE client_id = ? AND organization_id = ? AND provider_user_id = ?
           AND is_active = TRUE AND service_day IS NOT NULL`,
        [clientId, schoolId, providerUserId]
      );
      assignedDays = (aRows || [])
        .map((r) => String(r.service_day))
        .filter((d) => allowedDays.includes(d));
    } catch {
      assignedDays = assigned ? [serviceDay] : [];
    }

    res.json({
      ok: true,
      assigned,
      service_day: serviceDay,
      assigned_days: assignedDays,
      soft_schedule: soft,
      open_slots: openSlots,
      client_status_update: clientStatusUpdate
    });
  } catch (e) {
    try {
      await connection.rollback();
    } catch {
      // ignore
    }
    next(e);
  } finally {
    connection.release();
  }
};

/**
 * Place a client into an open soft-schedule slot (after day assignment).
 * POST /api/school-portal/:schoolId/clients/:clientId/place-in-open-slot
 * body: { providerUserId, serviceDay, slotIndex? } — uses first open slot if slotIndex omitted
 */
export const placeClientInOpenSoftSlot = async (req, res, next) => {
  try {
    const schoolId = parseInt(req.params.schoolId, 10);
    const clientId = parseInt(req.params.clientId, 10);
    const providerUserId = parseInt(req.body?.providerUserId ?? req.body?.provider_user_id, 10);
    const serviceDay = normalizeDay(req.body?.serviceDay ?? req.body?.service_day);
    const requestedIndex = req.body?.slotIndex != null ? parseInt(req.body.slotIndex, 10) : null;

    if (!schoolId || !clientId || !providerUserId || !serviceDay) {
      return res.status(400).json({
        error: { message: 'schoolId, clientId, providerUserId, and a valid serviceDay are required' }
      });
    }

    const access = await ensureSchoolAccess(req, schoolId);
    if (!access.ok) return res.status(access.status).json({ error: { message: access.message } });
    if (!canEditClientAssignedDay(req, providerUserId)) {
      return res.status(403).json({ error: { message: 'Access denied' } });
    }

    const onDay = await ensureProviderOnSchoolDay({
      schoolId,
      weekday: serviceDay,
      providerUserId,
      actorUserId: req.user?.id
    });
    if (!onDay.ok) return res.status(409).json({ error: { message: onDay.message } });

    // Client must be assigned to this provider/day.
    let eligible = false;
    try {
      const [rows] = await pool.execute(
        `SELECT 1 AS ok
         FROM client_provider_assignments
         WHERE client_id = ? AND organization_id = ? AND provider_user_id = ?
           AND service_day = ? AND is_active = TRUE
         LIMIT 1`,
        [clientId, schoolId, providerUserId, serviceDay]
      );
      eligible = !!rows?.[0];
    } catch (e) {
      const msg = String(e?.message || '');
      if (!msg.includes("doesn't exist") && !msg.includes('ER_NO_SUCH_TABLE')) throw e;
    }
    if (!eligible) {
      const [legacy] = await pool.execute(
        `SELECT provider_id, service_day, organization_id FROM clients WHERE id = ? LIMIT 1`,
        [clientId]
      );
      const c = legacy?.[0];
      eligible =
        !!c &&
        parseInt(c.organization_id, 10) === schoolId &&
        parseInt(c.provider_id || 0, 10) === providerUserId &&
        String(c.service_day || '') === serviceDay;
    }
    if (!eligible) {
      return res.status(409).json({
        error: { message: 'Client is not assigned to this provider/day yet.' }
      });
    }

    let clientStatusUpdate = null;
    try {
      clientStatusUpdate = await promoteClientForAssignedDay({ clientId, actorUserId: req.user?.id });
      const { markClientScheduledFromPlacement } = await import('../services/clientLifecycleStatus.service.js');
      const scheduled = await markClientScheduledFromPlacement({ clientId, actorUserId: req.user?.id });
      if (scheduled?.statusKey) {
        clientStatusUpdate = {
          ...(clientStatusUpdate || {}),
          client_status_key: scheduled.statusKey
        };
      }
    } catch {
      // Best-effort — never block the slot placement on the school-year/compliance rollup.
    }

    const soft = await loadSoftSlotsOrDefaults({ schoolId, weekday: serviceDay, providerUserId });
    const slots = (soft.slots || []).map((s) => ({
      id: s.id || null,
      start_time: s.start_time || null,
      end_time: s.end_time || null,
      note: s.note || null,
      client_id: s.client_id == null ? null : Number(s.client_id)
    }));

    // If client already placed, treat as success.
    if (slots.some((s) => Number(s.client_id) === clientId)) {
      return res.json({ ok: true, already_placed: true, slots, client_status_update: clientStatusUpdate });
    }

    let targetIdx = -1;
    if (requestedIndex != null && Number.isFinite(requestedIndex)) {
      const i = requestedIndex - 1;
      if (i >= 0 && i < slots.length && !slots[i].client_id) targetIdx = i;
    }
    if (targetIdx < 0) {
      targetIdx = slots.findIndex((s) => !s.client_id);
    }
    if (targetIdx < 0) {
      return res.status(409).json({ error: { message: 'No open soft-schedule slots for that day' } });
    }

    slots[targetIdx] = { ...slots[targetIdx], client_id: clientId };

    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      const [existingRows] = await connection.execute(
        `SELECT id
         FROM soft_schedule_slots
         WHERE school_organization_id = ? AND weekday = ? AND provider_user_id = ?
         FOR UPDATE`,
        [schoolId, serviceDay, providerUserId]
      );
      const existingIds = new Set((existingRows || []).map((r) => Number(r.id)));
      const keptIds = new Set();

      for (let i = 0; i < slots.length; i++) {
        const slot = slots[i];
        const slotIndex = i + 1;
        const isExisting = slot.id && existingIds.has(Number(slot.id));
        if (isExisting) {
          await connection.execute(
            `UPDATE soft_schedule_slots
             SET slot_index = ?, start_time = ?, end_time = ?, client_id = ?, note = ?, updated_by_user_id = ?
             WHERE id = ?`,
            [slotIndex, slot.start_time, slot.end_time, slot.client_id, slot.note, req.user.id, slot.id]
          );
          keptIds.add(Number(slot.id));
        } else {
          const [ins] = await connection.execute(
            `INSERT INTO soft_schedule_slots
              (school_organization_id, weekday, provider_user_id, slot_index, start_time, end_time, client_id, note, created_by_user_id, updated_by_user_id)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
              schoolId,
              serviceDay,
              providerUserId,
              slotIndex,
              slot.start_time,
              slot.end_time,
              slot.client_id,
              slot.note,
              req.user.id,
              req.user.id
            ]
          );
          keptIds.add(Number(ins.insertId));
        }
      }

      const toDelete = Array.from(existingIds).filter((id) => !keptIds.has(id));
      if (toDelete.length > 0) {
        const placeholders = toDelete.map(() => '?').join(',');
        await connection.execute(
          `DELETE FROM soft_schedule_slots WHERE school_organization_id = ? AND weekday = ? AND provider_user_id = ? AND id IN (${placeholders})`,
          [schoolId, serviceDay, providerUserId, ...toDelete]
        );
      }

      await connection.commit();
      const [outRows] = await pool.execute(
        `SELECT id, slot_index, start_time, end_time, client_id, note
         FROM soft_schedule_slots
         WHERE school_organization_id = ? AND weekday = ? AND provider_user_id = ?
         ORDER BY slot_index ASC`,
        [schoolId, serviceDay, providerUserId]
      );
      res.json({
        ok: true,
        already_placed: false,
        slot_index: targetIdx + 1,
        slots: outRows || [],
        client_status_update: clientStatusUpdate
      });
    } catch (e) {
      try {
        await connection.rollback();
      } catch {
        // ignore
      }
      throw e;
    } finally {
      connection.release();
    }
  } catch (e) {
    next(e);
  }
};

/**
 * GET /api/school-portal/:schoolId/providers/addable
 * Providers from the parent agency who can be affiliated to this school (with day/slots).
 */
export const listAddableSchoolProviders = async (req, res, next) => {
  try {
    const { schoolId } = req.params;
    const access = await ensureSchoolAccess(req, schoolId);
    if (!access.ok) return res.status(access.status).json({ error: { message: access.message } });
    if (!canAddSchoolProviders(req)) {
      return res.status(403).json({ error: { message: 'Only admin, superadmin, or support can add providers.' } });
    }

    const schoolOrgId = parseInt(schoolId, 10);
    const agencyId =
      (await OrganizationAffiliation.getActiveAgencyIdForOrganization(schoolOrgId)) ||
      (await AgencySchool.getActiveAgencyIdForSchool(schoolOrgId)) ||
      null;
    if (!agencyId) {
      return res.status(400).json({ error: { message: 'School is not linked to a parent agency' } });
    }

    let rows = [];
    try {
      const [r] = await pool.execute(
        `SELECT u.id AS provider_user_id,
                u.role,
                u.first_name,
                u.last_name,
                u.email,
                EXISTS(
                  SELECT 1 FROM provider_school_assignments psa
                  WHERE psa.provider_user_id = u.id
                    AND psa.school_organization_id = ?
                    AND psa.is_active = TRUE
                ) AS already_at_school
         FROM users u
         JOIN user_agencies ua_agency ON ua_agency.user_id = u.id AND ua_agency.agency_id = ?
         WHERE (u.is_active IS NULL OR u.is_active = TRUE)
           AND (u.is_archived IS NULL OR u.is_archived = FALSE)
           AND (u.status IS NULL OR UPPER(u.status) NOT IN ('ARCHIVED','PROSPECTIVE','INACTIVE_EMPLOYEE','TERMINATED_PENDING'))
           AND COALESCE(ua_agency.is_active, 1) = 1
           AND (u.role IN ('provider', 'provider_plus', 'intern', 'intern_plus', 'admin', 'super_admin') OR u.has_provider_access = TRUE)
         ORDER BY u.last_name ASC, u.first_name ASC`,
        [schoolOrgId, agencyId]
      );
      rows = r || [];
    } catch (e) {
      const msg = String(e?.message || '');
      if (!msg.includes('Unknown column')) throw e;
      const [r2] = await pool.execute(
        `SELECT u.id AS provider_user_id,
                u.role,
                u.first_name,
                u.last_name,
                u.email,
                EXISTS(
                  SELECT 1 FROM provider_school_assignments psa
                  WHERE psa.provider_user_id = u.id
                    AND psa.school_organization_id = ?
                    AND psa.is_active = TRUE
                ) AS already_at_school
         FROM users u
         JOIN user_agencies ua_agency ON ua_agency.user_id = u.id AND ua_agency.agency_id = ?
         WHERE COALESCE(ua_agency.is_active, 1) = 1
           AND (u.role IN ('provider', 'provider_plus', 'intern', 'intern_plus', 'admin', 'super_admin') OR u.has_provider_access = TRUE)
         ORDER BY u.last_name ASC, u.first_name ASC`,
        [schoolOrgId, agencyId]
      );
      rows = r2 || [];
    }

    rows = await filterAdministrativeCareCandidates(rows, agencyId);

    // Attach existing active days at this school (if any).
    const providerIds = rows.map((r) => Number(r.provider_user_id)).filter(Boolean);
    const daysByProvider = new Map();
    if (providerIds.length) {
      const placeholders = providerIds.map(() => '?').join(',');
      const [dayRows] = await pool.execute(
        `SELECT provider_user_id, day_of_week, slots_total, start_time, end_time
         FROM provider_school_assignments
         WHERE school_organization_id = ?
           AND provider_user_id IN (${placeholders})
           AND is_active = TRUE
         ORDER BY FIELD(day_of_week, 'Monday','Tuesday','Wednesday','Thursday','Friday'), day_of_week`,
        [schoolOrgId, ...providerIds]
      );
      for (const d of dayRows || []) {
        const pid = Number(d.provider_user_id);
        if (!daysByProvider.has(pid)) daysByProvider.set(pid, []);
        daysByProvider.get(pid).push({
          dayOfWeek: d.day_of_week,
          slotsTotal: d.slots_total,
          startTime: d.start_time,
          endTime: d.end_time
        });
      }
    }

    res.json(
      (rows || []).map((r) => ({
        provider_user_id: Number(r.provider_user_id),
        first_name: r.first_name,
        last_name: r.last_name,
        email: r.email,
        already_at_school: Boolean(r.already_at_school),
        active_days: daysByProvider.get(Number(r.provider_user_id)) || []
      }))
    );
  } catch (e) {
    next(e);
  }
};

/**
 * POST /api/school-portal/:schoolId/providers
 * Affiliate a parent-agency provider to this school and set day/slots (PSA + portal day sync).
 * Body: { providerUserId, dayOfWeek, slotsTotal, startTime?, endTime? }
 * Optional: days: [{ dayOfWeek, slotsTotal, startTime?, endTime? }] for multiple days.
 */
export const addSchoolProviderWithSchedule = async (req, res, next) => {
  try {
    const { schoolId } = req.params;
    const access = await ensureSchoolAccess(req, schoolId);
    if (!access.ok) return res.status(access.status).json({ error: { message: access.message } });
    if (!canAddSchoolProviders(req)) {
      return res.status(403).json({ error: { message: 'Only admin, superadmin, or support can add providers.' } });
    }

    const schoolOrgId = parseInt(schoolId, 10);
    const agencyId =
      (await OrganizationAffiliation.getActiveAgencyIdForOrganization(schoolOrgId)) ||
      (await AgencySchool.getActiveAgencyIdForSchool(schoolOrgId)) ||
      null;
    if (!agencyId) {
      return res.status(400).json({ error: { message: 'School is not linked to a parent agency' } });
    }

    const providerUserId = parseInt(req.body?.providerUserId, 10);
    if (!providerUserId) {
      return res.status(400).json({ error: { message: 'providerUserId is required' } });
    }

    // Provider must belong to the parent agency.
    const [agencyMembership] = await pool.execute(
      `SELECT 1 FROM user_agencies WHERE user_id = ? AND agency_id = ? AND COALESCE(is_active, 1) = 1 LIMIT 1`,
      [providerUserId, agencyId]
    );
    if (!agencyMembership?.[0]) {
      return res.status(400).json({
        error: { message: 'Provider must already be on the parent agency before they can be added to this school.' }
      });
    }

    // Confirm provider-like role.
    const [userRows] = await pool.execute(
      `SELECT id, role, has_provider_access, first_name, last_name
       FROM users WHERE id = ? LIMIT 1`,
      [providerUserId]
    );
    const user = userRows?.[0];
    if (!user) return res.status(404).json({ error: { message: 'Provider not found' } });
    const role = String(user.role || '').toLowerCase();
    if (!['provider', 'provider_plus', 'intern', 'intern_plus', 'admin', 'super_admin'].includes(role) && !user.has_provider_access) {
      return res.status(400).json({ error: { message: 'Selected user is not a provider' } });
    }
    if (isAdministrativeCareCandidate(user)) await requireStaffCareEligibility(providerUserId, agencyId);

    let daySpecs = Array.isArray(req.body?.days) ? req.body.days : null;
    if (!daySpecs || !daySpecs.length) {
      daySpecs = [
        {
          dayOfWeek: req.body?.dayOfWeek,
          slotsTotal: req.body?.slotsTotal,
          startTime: req.body?.startTime,
          endTime: req.body?.endTime
        }
      ];
    }

    const normalizedDays = [];
    for (const spec of daySpecs) {
      const dayOfWeek = normalizeDay(spec?.dayOfWeek);
      const slotsTotal = parseInt(spec?.slotsTotal, 10);
      if (!dayOfWeek) {
        return res.status(400).json({
          error: { message: `dayOfWeek is required (allowed: ${allowedDays.join(', ')})` }
        });
      }
      if (!Number.isFinite(slotsTotal) || slotsTotal < 1) {
        return res.status(400).json({ error: { message: 'slotsTotal must be a positive number' } });
      }
      const startTime = normalizeTime(spec?.startTime) || null;
      const endTime = normalizeTime(spec?.endTime) || null;
      if (startTime && endTime) {
        const a = timeToMinutes(startTime);
        const b = timeToMinutes(endTime);
        if (a != null && b != null && b <= a) {
          return res.status(400).json({ error: { message: 'End time must be after start time' } });
        }
      }
      normalizedDays.push({ dayOfWeek, slotsTotal, startTime, endTime });
    }

    // Affiliate provider to school org.
    try {
      await pool.execute(
        `INSERT INTO user_agencies (user_id, agency_id, is_active) VALUES (?, ?, 1)
         ON DUPLICATE KEY UPDATE is_active = 1`,
        [providerUserId, schoolOrgId]
      );
    } catch (e) {
      // Best-effort; some schemas may differ
      const msg = String(e?.message || '');
      if (!msg.includes('Duplicate') && !msg.includes('ER_DUP_ENTRY')) {
        // continue — PSA insert may still work for scheduling lists that join differently
      }
    }

    const assignments = [];
    for (const day of normalizedDays) {
      const [existing] = await pool.execute(
        `SELECT id, slots_total, slots_available FROM provider_school_assignments
         WHERE provider_user_id = ? AND school_organization_id = ? AND day_of_week = ?
         LIMIT 1`,
        [providerUserId, schoolOrgId, day.dayOfWeek]
      );

      if (!existing[0]) {
        const [result] = await pool.execute(
          `INSERT INTO provider_school_assignments
            (provider_user_id, school_organization_id, day_of_week, slots_total, slots_available, start_time, end_time, is_active)
           VALUES (?, ?, ?, ?, ?, ?, ?, 1)`,
          [
            providerUserId,
            schoolOrgId,
            day.dayOfWeek,
            day.slotsTotal,
            day.slotsTotal,
            day.startTime,
            day.endTime
          ]
        );
        const [rows] = await pool.execute(`SELECT * FROM provider_school_assignments WHERE id = ?`, [result.insertId]);
        assignments.push(rows[0] || null);
      } else {
        const oldTotal = parseInt(existing[0].slots_total ?? 0, 10);
        const oldAvail = parseInt(existing[0].slots_available ?? 0, 10);
        const used = Math.max(0, oldTotal - oldAvail);
        const nextSlotsAvailable = Math.max(0, day.slotsTotal - used);
        await pool.execute(
          `UPDATE provider_school_assignments
           SET slots_total = ?, slots_available = ?, start_time = ?, end_time = ?, is_active = 1
           WHERE id = ?`,
          [day.slotsTotal, nextSlotsAvailable, day.startTime, day.endTime, existing[0].id]
        );
        const [rows] = await pool.execute(`SELECT * FROM provider_school_assignments WHERE id = ?`, [existing[0].id]);
        assignments.push(rows[0] || null);
      }

      await syncSchoolPortalDayProvider({
        schoolId: schoolOrgId,
        providerUserId,
        weekday: day.dayOfWeek,
        isActive: true,
        actorUserId: req.user?.id
      });
    }

    enqueueD11ComplianceEnsure(providerUserId, {
      schoolOrganizationId: schoolOrgId,
      actorUserId: req.user?.id,
    });

    res.status(201).json({
      ok: true,
      providerUserId,
      providerName: [user.first_name, user.last_name].filter(Boolean).join(' ').trim(),
      schoolOrganizationId: schoolOrgId,
      assignments: assignments.filter(Boolean)
    });
  } catch (e) {
    next(e);
  }
};

