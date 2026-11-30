import pool from '../config/database.js';
import { filterAdministrativeCareCandidates } from '../services/staffCareEligibility.service.js';
import { syncSchoolPortalDayProvider } from '../services/schoolPortalDaySync.service.js';
import { enqueueD11ComplianceEnsure } from '../services/d11Compliance.service.js';
import { PROVIDER_ROLE_SQL } from '../services/clientAssignmentScope.service.js';

const parseAgencyId = (req) => {
  const raw = req.query.agencyId || req.body.agencyId || req.user?.agencyId;
  const id = parseInt(raw, 10);
  return Number.isFinite(id) && id > 0 ? id : null;
};

const normalizeDay = (d) => {
  const s = String(d || '').trim();
  const allowed = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
  return allowed.includes(s) ? s : null;
};

export const listProvidersForScheduling = async (req, res, next) => {
  try {
    const agencyId = parseAgencyId(req);
    if (!agencyId) return res.status(400).json({ error: { message: 'agencyId is required' } });
    const activeProvidersOnly = ['true', '1'].includes(String(req.query.activeProvidersOnly || '').toLowerCase());
    const includeTutoring = ['true','1'].includes(String(req.query.includeTutoring || '').toLowerCase());
    const tutoringRoles = includeTutoring ? ` OR LOWER(COALESCE(NULLIF(TRIM(ua.agency_role),''),u.role,'')) IN ('provider','provider_plus','intern','intern_plus','supervisor','facilitator','qbha','clinical_practice_assistant','tutor')` : '';
    const clientAssignmentsOnly = ['true','1'].includes(String(req.query.clientAssignmentsOnly||'').toLowerCase());
    const clientProviderRoles = `(${PROVIDER_ROLE_SQL} OR LOWER(COALESCE(u.role, '')) IN ('admin','super_admin'))`;
    const providerRoles = clientAssignmentsOnly ? clientProviderRoles : `(LOWER(COALESCE(u.role, '')) IN ('provider','provider_plus','intern','intern_plus','supervisor','clinical_practice_assistant','counselor','therapist','coach','employee','admin','super_admin') OR u.has_provider_access = TRUE${tutoringRoles})`;
    const providerFilter = activeProvidersOnly ? `
      AND COALESCE(ua.is_active, 1) = 1
      AND COALESCE(u.is_demo, 0) = 0
      AND (COALESCE(u.sees_clients, 1) = 1 OR LOWER(COALESCE(u.role, '')) IN ('admin','super_admin'))
      AND UPPER(COALESCE(u.status, '')) NOT IN ('INACTIVE','TERMINATED','SUSPENDED','DISABLED','DELETED')
      AND ${clientAssignmentsOnly ? clientProviderRoles : `(LOWER(COALESCE(u.role, '')) IN ('provider','provider_plus','intern','intern_plus','supervisor','clinical_practice_assistant','counselor','therapist','coach','facilitator','admin','super_admin') OR u.has_provider_access = TRUE${tutoringRoles})`}
    ` : '';

    // Backward compatible: some user fields may not exist yet (provider_accepting_new_clients, is_archived, etc).
    try {
      const [rows] = await pool.execute(
        `SELECT u.id,
                u.first_name,
                u.last_name,
                u.email,
                u.role,
                u.has_provider_access,
                u.is_active,
                u.status,
                u.is_archived,
                u.provider_accepting_new_clients
         FROM users u
         JOIN user_agencies ua ON ua.user_id = u.id
         WHERE ua.agency_id = ?
           AND (u.is_active IS NULL OR u.is_active = TRUE)
           AND (u.is_archived IS NULL OR u.is_archived = FALSE)
           AND (u.status IS NULL OR UPPER(u.status) NOT IN ('ARCHIVED','PROSPECTIVE','INACTIVE_EMPLOYEE','TERMINATED_PENDING'))
           AND ${providerRoles}
           ${includeTutoring ? 'AND COALESCE(ua.is_active, 1) = 1' : ''}
         ${providerFilter}
         ORDER BY u.last_name ASC, u.first_name ASC`,
        [agencyId]
      );
      res.json(activeProvidersOnly || clientAssignmentsOnly ? await filterAdministrativeCareCandidates(rows, agencyId) : rows);
    } catch (e) {
      const msg = String(e?.message || '');
      if (!msg.includes('Unknown column')) throw e;
      const [rows] = await pool.execute(
        `SELECT u.id, u.first_name, u.last_name, u.email, u.role, u.has_provider_access, u.is_active, u.status, u.is_archived
         FROM users u
         JOIN user_agencies ua ON ua.user_id = u.id
         WHERE ua.agency_id = ?
           AND (u.is_active IS NULL OR u.is_active = TRUE)
           AND (u.is_archived IS NULL OR u.is_archived = FALSE)
           AND (u.status IS NULL OR UPPER(u.status) NOT IN ('ARCHIVED','PROSPECTIVE','INACTIVE_EMPLOYEE','TERMINATED_PENDING'))
           AND ${providerRoles}
           ${includeTutoring ? 'AND COALESCE(ua.is_active, 1) = 1' : ''}
         ${providerFilter}
         ORDER BY u.last_name ASC, u.first_name ASC`,
        [agencyId]
      );
      const candidates = activeProvidersOnly || clientAssignmentsOnly ? await filterAdministrativeCareCandidates(rows, agencyId) : rows;
      res.json((candidates || []).map((r) => ({ ...r, provider_accepting_new_clients: true })));
    }
  } catch (e) {
    next(e);
  }
};

export const listProviderSchoolAssignments = async (req, res, next) => {
  try {
    const agencyId = parseAgencyId(req);
    if (!agencyId) return res.status(400).json({ error: { message: 'agencyId is required' } });

    const providerUserId = req.query.providerUserId ? parseInt(req.query.providerUserId, 10) : null;
    const schoolOrganizationId = req.query.schoolOrganizationId ? parseInt(req.query.schoolOrganizationId, 10) : null;

    const where = ['oa.agency_id = ?'];
    const values = [agencyId];
    if (providerUserId) {
      where.push('psa.provider_user_id = ?');
      values.push(providerUserId);
    }
    if (schoolOrganizationId) {
      where.push('psa.school_organization_id = ?');
      values.push(schoolOrganizationId);
    }

    const [rows] = await pool.execute(
      `SELECT psa.*,
              s.name AS school_name,
              u.first_name AS provider_first_name,
              u.last_name AS provider_last_name
       FROM provider_school_assignments psa
       JOIN agencies s ON s.id = psa.school_organization_id
       JOIN users u ON u.id = psa.provider_user_id
       JOIN organization_affiliations oa ON oa.organization_id = psa.school_organization_id AND oa.is_active = TRUE
       WHERE ${where.join(' AND ')}
       ORDER BY psa.school_organization_id ASC, psa.day_of_week ASC, u.last_name ASC, u.first_name ASC`,
      values
    );

    res.json(rows);
  } catch (e) {
    next(e);
  }
};

/**
 * List providers affiliated with a specific school org, regardless of schedule rows.
 * This supports rare cases where a provider is added to a school before days/times are configured.
 *
 * GET /api/provider-scheduling/affiliated-providers?agencyId=1&schoolOrganizationId=2
 */
export const listProvidersAffiliatedWithSchool = async (req, res, next) => {
  try {
    const agencyId = parseAgencyId(req);
    if (!agencyId) return res.status(400).json({ error: { message: 'agencyId is required' } });
    const schoolOrganizationId = req.query.schoolOrganizationId ? parseInt(req.query.schoolOrganizationId, 10) : null;
    if (!schoolOrganizationId) {
      return res.status(400).json({ error: { message: 'schoolOrganizationId is required' } });
    }

    // Ensure school is linked to agency (same gate as /assignments).
    const [aff] = await pool.execute(
      `SELECT id FROM organization_affiliations WHERE agency_id = ? AND organization_id = ? AND is_active = TRUE LIMIT 1`,
      [agencyId, schoolOrganizationId]
    );
    if (!aff[0] && req.user.role !== 'super_admin') {
      return res.status(403).json({ error: { message: 'School is not linked to this agency' } });
    }

    const PROVIDER_ROLE_SQL = `
      (
        LOWER(COALESCE(u.role, '')) IN (
          'provider', 'provider_plus', 'intern', 'intern_plus', 'supervisor',
          'clinical_practice_assistant', 'counselor', 'therapist', 'coach',
          'employee', 'admin', 'super_admin'
        )
        OR COALESCE(u.has_provider_access, 0) = 1
      )
    `;
    const ACTIVE_USER_SQL = `
      (u.is_active IS NULL OR u.is_active = TRUE)
      AND (u.is_archived IS NULL OR u.is_archived = FALSE)
      AND (u.status IS NULL OR UPPER(u.status) NOT IN ('ARCHIVED','PROSPECTIVE','INACTIVE_EMPLOYEE','TERMINATED_PENDING'))
    `;

    const mapRows = (rows) => (rows || []).map((r) => ({
      id: r.id,
      first_name: r.first_name,
      last_name: r.last_name,
      email: r.email,
      role: r.role,
      has_provider_access: r.has_provider_access
    }));

    // 1) Prefer dual membership (agency + school/clinical org) — school roster pattern.
    let rows = [];
    try {
      const [found] = await pool.execute(
        `SELECT DISTINCT u.id, u.first_name, u.last_name, u.email, u.role, u.has_provider_access
         FROM users u
         JOIN user_agencies ua_agency ON ua_agency.user_id = u.id AND ua_agency.agency_id = ?
         JOIN user_agencies ua_school ON ua_school.user_id = u.id AND ua_school.agency_id = ?
         WHERE ${ACTIVE_USER_SQL}
           AND ${PROVIDER_ROLE_SQL}
         ORDER BY u.last_name ASC, u.first_name ASC`,
        [agencyId, schoolOrganizationId]
      );
      rows = found || [];
    } catch (e) {
      const msg = String(e?.message || '');
      if (!msg.includes('Unknown column')) throw e;
      const [found] = await pool.execute(
        `SELECT DISTINCT u.id, u.first_name, u.last_name, u.email, u.role, u.has_provider_access
         FROM users u
         JOIN user_agencies ua_agency ON ua_agency.user_id = u.id AND ua_agency.agency_id = ?
         JOIN user_agencies ua_school ON ua_school.user_id = u.id AND ua_school.agency_id = ?
         WHERE (u.role IN ('provider') OR (u.has_provider_access = TRUE))
         ORDER BY u.last_name ASC, u.first_name ASC`,
        [agencyId, schoolOrganizationId]
      );
      rows = found || [];
    }

    // 2) Clinical / program affiliations often do not duplicate every clinician onto the
    // child org roster. Fall back to parent-agency membership (matches assignment upsert).
    if (!rows.length) {
      try {
        const [found] = await pool.execute(
          `SELECT DISTINCT u.id, u.first_name, u.last_name, u.email, u.role, u.has_provider_access
           FROM users u
           JOIN user_agencies ua ON ua.user_id = u.id AND ua.agency_id = ?
           WHERE ${ACTIVE_USER_SQL}
             AND ${PROVIDER_ROLE_SQL}
             AND COALESCE(ua.is_active, 1) = 1
           ORDER BY u.last_name ASC, u.first_name ASC`,
          [agencyId]
        );
        rows = found || [];
      } catch (e) {
        const msg = String(e?.message || '');
        if (!msg.includes('Unknown column')) throw e;
        const [found] = await pool.execute(
          `SELECT DISTINCT u.id, u.first_name, u.last_name, u.email, u.role, u.has_provider_access
           FROM users u
           JOIN user_agencies ua ON ua.user_id = u.id AND ua.agency_id = ?
           WHERE (u.role IN ('provider','provider_plus','admin','super_admin','counselor','therapist')
             OR (u.has_provider_access = TRUE))
           ORDER BY u.last_name ASC, u.first_name ASC`,
          [agencyId]
        );
        rows = found || [];
      }
    }

    return res.json(mapRows(rows));
  } catch (e) {
    next(e);
  }
};

export const upsertProviderSchoolAssignment = async (req, res, next) => {
  try {
    const agencyId = parseAgencyId(req);
    if (!agencyId) return res.status(400).json({ error: { message: 'agencyId is required' } });

    const providerUserId = parseInt(req.body.providerUserId, 10);
    const schoolOrganizationId = parseInt(req.body.schoolOrganizationId, 10);
    const dayOfWeek = normalizeDay(req.body.dayOfWeek);
    const slotsTotal = parseInt(req.body.slotsTotal, 10);
    const startTime = req.body.startTime || null;
    const endTime = req.body.endTime || null;
    const isActive = req.body.isActive === undefined ? true : (req.body.isActive === true || req.body.isActive === 'true');
    const acceptingNewClientsOverride =
      req.body.acceptingNewClientsOverride === undefined || req.body.acceptingNewClientsOverride === null || req.body.acceptingNewClientsOverride === ''
        ? null
        : (req.body.acceptingNewClientsOverride === true || req.body.acceptingNewClientsOverride === 'true' || req.body.acceptingNewClientsOverride === 1 || req.body.acceptingNewClientsOverride === '1');

    if (!providerUserId || !schoolOrganizationId || !dayOfWeek || !Number.isFinite(slotsTotal) || slotsTotal < 0) {
      return res.status(400).json({
        error: { message: 'providerUserId, schoolOrganizationId, dayOfWeek, and non-negative slotsTotal are required' }
      });
    }

    // Ensure school is linked to agency
    const [aff] = await pool.execute(
      `SELECT id FROM organization_affiliations WHERE agency_id = ? AND organization_id = ? AND is_active = TRUE LIMIT 1`,
      [agencyId, schoolOrganizationId]
    );
    if (!aff[0] && req.user.role !== 'super_admin') {
      return res.status(403).json({ error: { message: 'School is not linked to this agency' } });
    }

    // Upsert: set slots_available to slotsTotal when creating; when updating, clamp slots_available to slotsTotal if needed.
    const [existing] = await pool.execute(
      `SELECT id, slots_total, slots_available FROM provider_school_assignments
       WHERE provider_user_id = ? AND school_organization_id = ? AND day_of_week = ?
       LIMIT 1`,
      [providerUserId, schoolOrganizationId, dayOfWeek]
    );

    if (!existing[0]) {
      // Ensure provider is in user_agencies for the school so they appear in School Portal Providers list.
      try {
        await pool.execute(
          `INSERT INTO user_agencies (user_id, agency_id) VALUES (?, ?) ON DUPLICATE KEY UPDATE user_id = user_id`,
          [providerUserId, schoolOrganizationId]
        );
      } catch (e) {
        // Best-effort; do not block assignment creation
      }

      const [result] = await pool.execute(
        `INSERT INTO provider_school_assignments
          (provider_user_id, school_organization_id, day_of_week, slots_total, slots_available, start_time, end_time, is_active, accepting_new_clients_override)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [providerUserId, schoolOrganizationId, dayOfWeek, slotsTotal, slotsTotal, startTime, endTime, isActive ? 1 : 0, acceptingNewClientsOverride]
      );
      const [rows] = await pool.execute(`SELECT * FROM provider_school_assignments WHERE id = ?`, [result.insertId]);

      // Keep School Portal weekday/provider rows in sync with provider work-hour config.
      await syncSchoolPortalDayProvider({
        schoolId: schoolOrganizationId,
        providerUserId,
        weekday: dayOfWeek,
        isActive,
        actorUserId: req.user?.id
      });
      if (isActive) {
        enqueueD11ComplianceEnsure(providerUserId, {
          schoolOrganizationId,
          actorUserId: req.user?.id,
        });
      }
      return res.status(201).json(rows[0] || null);
    }

    // Ensure provider remains in user_agencies for the school (idempotent).
    try {
      await pool.execute(
        `INSERT INTO user_agencies (user_id, agency_id) VALUES (?, ?) ON DUPLICATE KEY UPDATE user_id = user_id`,
        [providerUserId, schoolOrganizationId]
      );
    } catch {
      // Best-effort
    }

    // Preserve used slots so reducing total doesn't incorrectly "refund" availability.
    const oldTotal = parseInt(existing[0].slots_total ?? 0, 10);
    const oldAvail = parseInt(existing[0].slots_available ?? 0, 10);
    const used = Math.max(0, oldTotal - oldAvail);
    const nextSlotsAvailable = Math.max(0, slotsTotal - used);
    await pool.execute(
      `UPDATE provider_school_assignments
       SET slots_total = ?, slots_available = ?, start_time = ?, end_time = ?, is_active = ?, accepting_new_clients_override = ?
       WHERE id = ?`,
      [slotsTotal, nextSlotsAvailable, startTime, endTime, isActive ? 1 : 0, acceptingNewClientsOverride, existing[0].id]
    );
    const [rows] = await pool.execute(`SELECT * FROM provider_school_assignments WHERE id = ?`, [existing[0].id]);

    // Keep School Portal weekday/provider rows in sync with provider work-hour config.
    await syncSchoolPortalDayProvider({
      schoolId: schoolOrganizationId,
      providerUserId,
      weekday: dayOfWeek,
      isActive,
      actorUserId: req.user?.id
    });
    if (isActive) {
      enqueueD11ComplianceEnsure(providerUserId, {
        schoolOrganizationId,
        actorUserId: req.user?.id,
      });
    }
    res.json(rows[0] || null);
  } catch (e) {
    next(e);
  }
};

export const availabilityReport = async (req, res, next) => {
  try {
    const agencyId = parseAgencyId(req);
    if (!agencyId) return res.status(400).json({ error: { message: 'agencyId is required' } });

    const [rows] = await pool.execute(
      `SELECT
         psa.school_organization_id,
         s.name AS school_name,
         psa.day_of_week,
         SUM(psa.slots_total) AS slots_total,
         SUM(psa.slots_available) AS slots_available
       FROM provider_school_assignments psa
       JOIN agencies s ON s.id = psa.school_organization_id
       JOIN organization_affiliations oa ON oa.organization_id = psa.school_organization_id AND oa.agency_id = ? AND oa.is_active = TRUE
       WHERE psa.is_active = TRUE
       GROUP BY psa.school_organization_id, psa.day_of_week
       ORDER BY s.name ASC, psa.day_of_week ASC`,
      [agencyId]
    );
    res.json(rows);
  } catch (e) {
    next(e);
  }
};

