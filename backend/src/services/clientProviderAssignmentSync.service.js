import {hasTerminalClientStatus} from './clientTerminationRoster.service.js';
import { resolveClientProviderHolds } from './publicProviderHold.service.js';
import { resolveAssignedEnrollmentWaitlist } from './providerEnrollmentWaitlist.service.js';
import pool from '../config/database.js';
import { queueSchoolClientStatusEmails } from './schoolClientStatusEmail.service.js';
import { cancelPendingFamilyIntroductions, queueFamilyIntroduction } from './familyIntroductionEmail.service.js';

async function queueInitialSchoolContact(connection, clientId) {
  const { queueSchoolContactAssignments } = await import('./schoolContactAutomation.service.js');
  await queueSchoolContactAssignments(connection, { clientId });
}

/**
 * Ensure an active client_provider_assignments row exists for client+org+provider.
 * Idempotent; safe to call when the row already exists.
 */
export async function ensureClientProviderAssignmentRow(
  connection,
  { clientId, organizationId, providerUserId, serviceDay = null, userId = null, isPrimary = false }
) {
  const cid = parseInt(clientId, 10);
  const oid = parseInt(organizationId, 10);
  const pid = parseInt(providerUserId, 10);
  if (!cid || !oid || !pid) return { ok: false, reason: 'missing_ids' };

  const { assertNewProviderCoverageAdmission } = await import('./clientCoverageAdmission.service.js');
  await assertNewProviderCoverageAdmission(cid, pid, { db: connection });

  const day = serviceDay ? String(serviceDay).trim() : null;
  const allowedDays = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'];
  const normalizedDay = day && allowedDays.includes(day) ? day : null;

  try {
    if (isPrimary) {
      try {
        await connection.execute(
          `UPDATE client_provider_assignments
           SET is_primary = FALSE, updated_by_user_id = ?, updated_at = CURRENT_TIMESTAMP
           WHERE client_id = ?`,
          [userId || null, cid]
        );
      } catch {
        // is_primary column may not exist on older DBs
      }
    }

    await connection.execute(
      `INSERT INTO client_provider_assignments
        (client_id, organization_id, provider_user_id, service_day, is_active, created_by_user_id, updated_by_user_id${isPrimary ? ', is_primary' : ''})
       VALUES (?, ?, ?, ?, TRUE, ?, ?${isPrimary ? ', TRUE' : ''})
       ON DUPLICATE KEY UPDATE
         service_day = COALESCE(VALUES(service_day), service_day),
         is_active = TRUE,
         updated_by_user_id = VALUES(updated_by_user_id),
         updated_at = CURRENT_TIMESTAMP${isPrimary ? ', is_primary = TRUE' : ''}`,
      [cid, oid, pid, normalizedDay, userId || null, userId || null]
    );
    return { ok: true };
  } catch (e) {
    const msg = String(e?.message || '');
    const missing = msg.includes("doesn't exist") || msg.includes('ER_NO_SUCH_TABLE');
    if (missing) return { ok: false, reason: 'missing_table' };
    throw e;
  }
}

/**
 * Mirror legacy clients.provider_id onto the chart’s primary affiliation only.
 */
export async function syncLegacyProviderToAffiliatedOrgs(
  connection,
  { clientId, userId = null, serviceDay = null, isPrimary = false, schoolId = null }
) {
  const cid = parseInt(clientId, 10);
  if (!cid) return { repaired: 0 };

  const [clientRows] = await connection.execute(
    `SELECT c.provider_id,c.service_day,c.organization_id,c.status,s.status_key AS client_status_key,s.label AS client_status_label
     FROM clients c LEFT JOIN client_statuses s ON s.id=c.client_status_id WHERE c.id=? LIMIT 1`,
    [cid]
  );
  if(clientRows[0]?.status==='ARCHIVED'||hasTerminalClientStatus(clientRows[0]))return {repaired:0};
  const providerUserId = parseInt(clientRows?.[0]?.provider_id, 10);
  if (!providerUserId) return { repaired: 0 };

  const effectiveDay =
    serviceDay !== undefined && serviceDay !== null
      ? serviceDay
      : clientRows?.[0]?.service_day
        ? String(clientRows[0].service_day).trim()
        : null;

  const organizationId = Number(clientRows[0]?.organization_id);
  if (!organizationId || (schoolId && Number(schoolId) !== organizationId)) return { repaired: 0 };

  const [[affiliation]] = await connection.execute(
    'SELECT organization_id FROM client_organization_assignments WHERE client_id=? AND organization_id=? AND is_active=1',
    [cid, organizationId]
  );
  if (!affiliation) return { repaired: 0 };

  const [existing] = await connection.execute(
    'SELECT id FROM client_provider_assignments WHERE client_id=? AND provider_user_id=? AND is_active=1',
    [cid, providerUserId]
  );
  if (existing.length) return { repaired: 0 };

  const result = await ensureClientProviderAssignmentRow(connection, {
    clientId: cid, organizationId, providerUserId, serviceDay: effectiveDay, userId, isPrimary
  });
  return { repaired: result.ok ? 1 : 0, organizationId: result.ok ? organizationId : null };
}

/**
 * Deactivate all org-scoped provider assignments for a client (e.g. legacy provider cleared).
 */
export async function deactivateClientProviderAssignments(connection, { clientId, userId = null }) {
  const cid = parseInt(clientId, 10);
  if (!cid) return { deactivated: 0 };
  try {
    const [result] = await connection.execute(
      `UPDATE client_provider_assignments
       SET is_active = FALSE, updated_by_user_id = ?, updated_at = CURRENT_TIMESTAMP
       WHERE client_id = ? AND is_active = TRUE`,
      [userId || null, cid]
    );
    return { deactivated: Number(result?.affectedRows || 0) };
  } catch (e) {
    const msg = String(e?.message || '');
    const missing = msg.includes("doesn't exist") || msg.includes('ER_NO_SUCH_TABLE');
    if (missing) return { deactivated: 0 };
    throw e;
  }
}

/**
 * Mirror the primary (or most recent) active CPA row onto legacy clients.provider_id / service_day.
 */
export async function syncPrimaryLegacyFromClientAssignments(connection, { clientId, userId = null }) {
  const cid = parseInt(clientId, 10);
  if (!cid) return { ok: false };

  let next = null;
  try {
    const [nextRows] = await connection.execute(
      `SELECT provider_user_id, service_day
       FROM client_provider_assignments
       WHERE client_id = ? AND is_active = TRUE
       ORDER BY (CASE WHEN is_primary = TRUE OR is_primary = 1 THEN 1 ELSE 0 END) DESC, updated_at DESC
       LIMIT 1`,
      [cid]
    );
    next = nextRows?.[0] || null;
  } catch (e) {
    const msg = String(e?.message || '');
    const missingIsPrimary = msg.includes('Unknown column') && msg.includes('is_primary');
    if (!missingIsPrimary) throw e;
    const [nextRows] = await connection.execute(
      `SELECT provider_user_id, service_day
       FROM client_provider_assignments
       WHERE client_id = ? AND is_active = TRUE
       ORDER BY updated_at DESC
       LIMIT 1`,
      [cid]
    );
    next = nextRows?.[0] || null;
  }

  try {
    await connection.execute(
      `UPDATE clients
       SET provider_id = ?, service_day = ?, updated_by_user_id = COALESCE(?, updated_by_user_id), last_activity_at = CURRENT_TIMESTAMP
       WHERE id = ?`,
      [next?.provider_user_id || null, next?.service_day || null, userId || null, cid]
    );
    return { ok: true };
  } catch {
    return { ok: false };
  }
}

/**
 * Central hook after legacy clients.provider_id / service_day changes (any code path).
 */
export async function afterLegacyProviderFieldsChanged(
  connection,
  { clientId, userId = null, providerUserId, serviceDay = undefined, isPrimary = true }
) {
  const cid = parseInt(clientId, 10);
  if (!cid) return;

  const cleared =
    providerUserId === null || providerUserId === '' || providerUserId === undefined
      ? providerUserId === null || providerUserId === ''
      : false;

  if (cleared) {
    await resolveClientProviderHolds(connection,{clientId:cid,userId});
    await deactivateClientProviderAssignments(connection, { clientId: cid, userId });
    await queueSchoolClientStatusEmails(connection, { clientId: cid, actorUserId: userId });
    await cancelPendingFamilyIntroductions(connection, cid);
    const { reconcileClientEnrollmentStatus } = await import('./clientEnrollmentStatus.service.js');
    const [[chart]] = await connection.execute('SELECT agency_id FROM clients WHERE id=?', [cid]);
    if (chart) await reconcileClientEnrollmentStatus({clientId:cid,agencyId:chart.agency_id,actorUserId:userId},connection);
    return;
  }

  const pid = parseInt(providerUserId, 10);
  if (!pid) return;
  const { reconcileClientEnrollmentStatus } = await import('./clientEnrollmentStatus.service.js');
  const [[chart]] = await connection.execute('SELECT agency_id FROM clients WHERE id=?', [cid]);
  if (chart) await reconcileClientEnrollmentStatus({ clientId:cid, agencyId:chart.agency_id, actorUserId:userId }, connection);

  await resolveClientProviderHolds(connection,{clientId:cid,userId});
  await resolveAssignedEnrollmentWaitlist(connection, cid);
  const sync = await syncLegacyProviderToAffiliatedOrgs(connection, {
    clientId: cid,
    userId,
    serviceDay,
    isPrimary
  });
  await queueSchoolClientStatusEmails(connection, { clientId: cid, assignmentSchoolId: sync.organizationId, actorUserId: userId });
  await queueFamilyIntroduction(connection, { clientId: cid });
  await queueInitialSchoolContact(connection, cid);
}

/**
 * Central hook after scoped CPA upsert/delete — keep legacy columns aligned.
 */
async function promoteAssignedSchoolClientToReadyToSchedule(connection, { clientId, userId = null }) {
  try {
    const [[row]] = await connection.execute(
      `SELECT c.id, c.agency_id, c.provider_id, c.service_day, c.client_status_id, c.onboarding_docs_json,
              cs.status_key AS client_status_key
       FROM clients c
       LEFT JOIN client_statuses cs ON cs.id = c.client_status_id
       WHERE c.id = ?
       LIMIT 1`,
      [clientId]
    );
    if (!row || !Number(row.provider_id) || !String(row.service_day || '').trim()) return;
    const key = String(row.client_status_key || '').trim().toLowerCase();
    const promotable = new Set(['packet', 'received', 'in_process', 'needs_day_assignment', 'pending_corrections']);
    if (!promotable.has(key)) return;
    const [[readyRow]] = await connection.execute(
      `SELECT id FROM client_statuses WHERE agency_id = ? AND LOWER(status_key) = 'ready_to_schedule' AND is_active = TRUE LIMIT 1`,
      [row.agency_id]
    );
    if (!readyRow?.id || Number(readyRow.id) === Number(row.client_status_id)) return;
    await connection.execute(
      `UPDATE clients SET client_status_id = ?, updated_by_user_id = ? WHERE id = ?`,
      [readyRow.id, userId || null, clientId]
    );
    await connection.execute(
      `INSERT INTO client_status_history (client_id, changed_by_user_id, field_changed, from_value, to_value, note)
       VALUES (?, ?, 'client_status_id', ?, ?, ?)`,
      [
        clientId,
        userId || null,
        row.client_status_id ? String(row.client_status_id) : null,
        String(readyRow.id),
        key === 'pending_corrections'
          ? 'Day and provider assigned — moved to Ready to Schedule (pending document signature / verbal acknowledgment task retained)'
          : 'Day and provider assigned — moved to Ready to Schedule'
      ]
    ).catch(() => null);
  } catch {
    // Best-effort status promotion; never block assignment save
  }
}

export async function afterScopedProviderAssignmentChanged(connection, { clientId, userId = null, forceLegacy = false, assignmentSchoolId = null }) {
  const cid = parseInt(clientId, 10);
  if (!cid) return;
  await resolveClientProviderHolds(connection,{clientId:cid,userId});
  await resolveAssignedEnrollmentWaitlist(connection, cid);
  if (forceLegacy) {
    await syncPrimaryLegacyFromClientAssignments(connection, { clientId: cid, userId });
    await promoteAssignedSchoolClientToReadyToSchedule(connection, { clientId: cid, userId });
    await queueSchoolClientStatusEmails(connection, { clientId: cid, assignmentSchoolId, actorUserId: userId });
    await queueFamilyIntroduction(connection, { clientId: cid });
    await queueInitialSchoolContact(connection, cid);
    return;
  }

  const [clientRows] = await connection.execute(`SELECT provider_id FROM clients WHERE id = ? LIMIT 1`, [cid]);
  const hasLegacy = !!parseInt(clientRows?.[0]?.provider_id, 10);
  if (!hasLegacy) {
    await syncPrimaryLegacyFromClientAssignments(connection, { clientId: cid, userId });
  }
  await promoteAssignedSchoolClientToReadyToSchedule(connection, { clientId: cid, userId });
  await queueSchoolClientStatusEmails(connection, { clientId: cid, assignmentSchoolId, actorUserId: userId });
  await queueFamilyIntroduction(connection, { clientId: cid });
  await queueInitialSchoolContact(connection, cid);
}

/**
 * Fill roster/provider views when clients.provider_id is set but org-scoped CPA rows are missing.
 */
export function enrichSchoolRosterClientProviders(rows) {
  return (rows || []).map((row) => {
    const providerIds = String(row.provider_ids || '').trim();
    const legacyPid = parseInt(row.legacy_provider_id, 10);
    if (providerIds || !legacyPid) return row;

    const first = String(row.legacy_provider_first_name || '').trim();
    const last = String(row.legacy_provider_last_name || '').trim();
    const name = [first, last].filter(Boolean).join(' ').trim() || `Provider ${legacyPid}`;
    const legacyDay = row.legacy_service_day ? String(row.legacy_service_day).trim() : '';

    return {
      ...row,
      provider_ids: String(legacyPid),
      provider_name: name,
      service_day: row.service_day || legacyDay || null,
      provider_day_pairs:
        row.provider_day_pairs || `${legacyPid}:${name}:${legacyDay}`
    };
  });
}

/**
 * Best-effort repair for roster loads: create missing CPA rows from legacy provider_id.
 */
export async function repairMissingProviderAssignmentsForSchool(schoolOrganizationId, clients, userId = null) {
  const schoolId = parseInt(schoolOrganizationId, 10);
  if (!schoolId) return { repaired: 0, clientIds: [] };

  const candidates = (clients || []).filter((c) => {
    const legacyPid = parseInt(c.legacy_provider_id, 10);
    const providerIds = String(c.provider_ids || '').trim();
    return legacyPid && !providerIds && c.status!=='ARCHIVED' && !hasTerminalClientStatus(c);
  });
  if (!candidates.length) return { repaired: 0, clientIds: [] };

  const connection = await pool.getConnection();
  let repaired = 0;
  const clientIds = [];
  try {
    for (const client of candidates) {
      const result = await syncLegacyProviderToAffiliatedOrgs(connection, {
        clientId: client.id,
        userId,
        serviceDay: client.legacy_service_day || null,
        schoolId
      });
      if (result.repaired > 0) {
        repaired += result.repaired || 0;
        clientIds.push(parseInt(client.id, 10));
      }
    }
  } finally {
    connection.release();
  }
  return { repaired, clientIds: [...new Set(clientIds.filter(Boolean))] };
}

/**
 * Re-load org-scoped provider fields for roster rows after CPA repair.
 */
export async function refreshSchoolRosterProviderFields(schoolOrganizationId, clients, clientIds = null) {
  const schoolId = parseInt(schoolOrganizationId, 10);
  const ids = [...new Set((clientIds || (clients || []).map((c) => parseInt(c.id, 10))).filter(Boolean))];
  if (!schoolId || !ids.length) return clients || [];

  const placeholders = ids.map(() => '?').join(',');
  const [rows] = await pool.execute(
    `SELECT
       c.id,
       GROUP_CONCAT(DISTINCT CONCAT(u.first_name, ' ', u.last_name) ORDER BY u.last_name ASC, u.first_name ASC SEPARATOR ', ') AS provider_name,
       GROUP_CONCAT(DISTINCT cpa.provider_user_id ORDER BY u.last_name ASC, u.first_name ASC SEPARATOR ',') AS provider_ids,
       GROUP_CONCAT(DISTINCT cpa.service_day ORDER BY FIELD(cpa.service_day,'Monday','Tuesday','Wednesday','Thursday','Friday') SEPARATOR ', ') AS service_day,
       GROUP_CONCAT(
         CONCAT(
           cpa.provider_user_id, ':',
           COALESCE(NULLIF(TRIM(CONCAT(COALESCE(u.first_name, ''), ' ', COALESCE(u.last_name, ''))), ''), 'Provider'),
           ':',
           COALESCE(cpa.service_day, '')
         )
         ORDER BY u.last_name ASC, u.first_name ASC, FIELD(cpa.service_day,'Monday','Tuesday','Wednesday','Thursday','Friday')
         SEPARATOR '|'
       ) AS provider_day_pairs,
       MIN(cpa.created_at) AS provider_assigned_at
     FROM clients c
     JOIN client_organization_assignments coa
       ON coa.client_id = c.id
      AND coa.organization_id = ?
      AND coa.is_active = TRUE
     LEFT JOIN client_provider_assignments cpa
       ON cpa.client_id = c.id
      AND cpa.organization_id = coa.organization_id
      AND cpa.is_active = TRUE
     LEFT JOIN users u ON u.id = cpa.provider_user_id
     WHERE c.id IN (${placeholders})
     GROUP BY c.id`,
    [schoolId, ...ids]
  );

  const byId = new Map((rows || []).map((r) => [parseInt(r.id, 10), r]));
  return (clients || []).map((row) => {
    const fresh = byId.get(parseInt(row.id, 10));
    if (!fresh) return row;
    return {
      ...row,
      provider_name: fresh.provider_name || row.provider_name || null,
      provider_ids: fresh.provider_ids || row.provider_ids || null,
      service_day: fresh.service_day || row.service_day || null,
      provider_day_pairs: fresh.provider_day_pairs || row.provider_day_pairs || null,
      provider_assigned_at: fresh.provider_assigned_at || row.provider_assigned_at || null
    };
  });
}
