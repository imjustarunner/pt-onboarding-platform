import { clientServiceAssignmentSql } from '../utils/clientServiceAssignmentSql.js';
/**
 * Shared client record access — used by getClientById, demographics, notes,
 * and middleware. Assigned clinicians must be able to open clients on their
 * caseload even when user_agencies membership doesn't match client.agency_id
 * (school org vs parent agency mismatch).
 */
import pool from '../config/database.js';
import {canAccessHubClient} from './hubPeopleAccess.service.js';
import User from '../models/User.model.js';
import Client from '../models/Client.model.js';

const CLINICIAN_ROLES = new Set([
  'provider',
  'provider_plus',
  'intern',
  'intern_plus',
  'clinical_practice_assistant'
]);

const PROVIDER_ASSIGNMENT_ROLES = new Set(['provider', 'provider_plus']);

export async function providerHasDirectClientAssignment({ userId, clientId, client = null, agencyId = null }) {
  const uid = parseInt(userId, 10);
  const cid = parseInt(clientId, 10);
  if (!uid || !cid) return false;

  try {
    const [rows] = await pool.execute(
      `SELECT 1
       FROM client_provider_assignments
       WHERE client_id = ?
         AND provider_user_id = ?
         AND is_active = TRUE
       LIMIT 1`,
      [cid, uid]
    );
    if (rows?.[0]) return true;
  } catch (e) {
    const msg = String(e?.message || '');
    const missing = msg.includes("doesn't exist") || msg.includes('ER_NO_SUCH_TABLE');
    if (!missing) throw e;
  }

  if (parseInt(client?.provider_id || 0, 10) === uid) return true;

  // Counseling in a linked agency with active provider membership is caseload access.
  // When a caller supplies a workspace, only that workspace's service qualifies.
  // A tutoring/consultation assignment alone cannot open the clinical chart.
  const service = clientServiceAssignmentSql({providerId:uid,agencyId,serviceKind:'counseling'});
  const [rows] = await pool.execute(`SELECT c.id FROM clients c WHERE c.id=? AND ${service.sql} LIMIT 1`, [cid,...service.params]);
  if (rows?.length) return true;
  return false;
}

export async function providerHasAssignedClientAccess(args) {
  if (await providerHasDirectClientAssignment(args)) return true;
  const {userId, clientId, client} = args;
  if (client?.agency_id) return canAccessHubClient({userId,clientId,agencyId:client.agency_id});
  return false;
}

/**
 * Membership / school-scope access without requiring an assignment row.
 */
export async function userHasClientScopeMembership({ userId, client, memberIds: preloadedMemberIds = null }) {
  if (!userId || !client) return false;
  let memberIds = preloadedMemberIds;
  if (!memberIds) {
    const orgs = await User.getAgencies(userId);
    memberIds = new Set(
      (orgs || []).map((o) => Number(o.id)).filter((n) => Number.isFinite(n) && n > 0)
    );
  }
  const agencyId = Number(client.agency_id) || 0;
  const orgId = Number(client.organization_id) || 0;

  if (agencyId && memberIds.has(agencyId)) return true;
  if (orgId && memberIds.has(orgId)) return true;

  const cid = Number(client.id) || 0;
  if (cid && memberIds.size) {
    try {
      const ids = [...memberIds];
      const ph = ids.map(() => '?').join(',');
      const [rows] = await pool.execute(
        `SELECT 1
         FROM client_agency_assignments
         WHERE client_id = ?
           AND is_active = TRUE
           AND agency_id IN (${ph})
         LIMIT 1`,
        [cid, ...ids]
      );
      if (rows?.length) return true;
    } catch {
      /* table may not exist */
    }
  }

  // Provider assigned to the client's school org via PSA
  if (orgId) {
    try {
      const [psa] = await pool.execute(
        `SELECT 1
         FROM provider_school_assignments
         WHERE provider_user_id = ?
           AND school_organization_id = ?
           AND (is_active = 1 OR is_active IS NULL OR is_active = TRUE)
         LIMIT 1`,
        [userId, orgId]
      );
      if (psa?.length) return true;
    } catch {
      /* ignore */
    }
  }

  // User's agency affiliates with the client's school organization
  if (orgId && memberIds.size) {
    const ids = [...memberIds];
    const ph = ids.map(() => '?').join(',');
    try {
      const [aff] = await pool.execute(
        `SELECT 1
         FROM organization_affiliations
         WHERE organization_id = ?
           AND agency_id IN (${ph})
           AND (is_active = 1 OR is_active IS NULL OR is_active = TRUE)
         LIMIT 1`,
        [orgId, ...ids]
      );
      if (aff?.length) return true;
    } catch {
      try {
        const [aff] = await pool.execute(
          `SELECT 1
           FROM organization_affiliations
           WHERE organization_id = ?
             AND active_agency_id IN (${ph})
           LIMIT 1`,
          [orgId, ...ids]
        );
        if (aff?.length) return true;
      } catch {
        /* ignore */
      }
    }
    try {
      const [schools] = await pool.execute(
        `SELECT 1
         FROM agency_schools
         WHERE school_organization_id = ?
           AND agency_id IN (${ph})
           AND (is_active = 1 OR is_active IS NULL OR is_active = TRUE)
         LIMIT 1`,
        [orgId, ...ids]
      );
      if (schools?.length) return true;
    } catch {
      /* ignore */
    }
  }

  return false;
}

/**
 * Resolve whether the user may load a client record (detail / demographics / notes).
 * @returns {{ ok: true, client, isAssignedClinician: boolean, hasAgencyAccess: boolean }
 *          | { ok: false, status: number, message: string, client: object|null }}
 */
async function ensureBatchContextLoaded(batchContext, userId) {
  if (!batchContext || !Array.isArray(batchContext.clientIds) || !batchContext.clientIds.length) return;
  if (!batchContext._loadPromise) {
    batchContext._loadPromise = (async () => {
      const ids = batchContext.clientIds;
      const agencyId = Number(batchContext.agencyId) || 0;
      const ph = ids.map(() => '?').join(',');
      const [[clientRows], orgs] = await Promise.all([
        pool.execute(
          `SELECT c.id, c.agency_id, c.organization_id, c.provider_id,
                  (c.agency_id = ? OR EXISTS (
                    SELECT 1 FROM client_agency_assignments ca
                    WHERE ca.client_id = c.id AND ca.agency_id = ? AND ca.is_active = 1
                  )) AS in_agency
           FROM clients c
           WHERE c.id IN (${ph})`,
          [agencyId, agencyId, ...ids]
        ),
        User.getAgencies(userId)
      ]);
      if (Array.isArray(clientRows)) {
        batchContext.clientById = new Map(clientRows.map((r) => [Number(r.id), r]));
        batchContext.agencyMemberClientIds = new Set(clientRows.filter((r) => r.in_agency).map((r) => Number(r.id)));
      }
      if (Array.isArray(orgs)) {
        batchContext.memberIds = new Set(orgs.map((o) => Number(o.id)).filter((n) => Number.isFinite(n) && n > 0));
      }
    })().catch(() => {
      // Fall back to individual per-client lookups if batch prefetch fails.
    });
  }
  await batchContext._loadPromise;
}

export async function resolveClientRecordAccess({
  userId,
  role,
  clientId = null,
  client = null,
  includeSensitive = true,
  memberIds = null,
  batchContext = null
} = {}) {
  const roleNorm = String(role || '').toLowerCase();
  if (batchContext) {
    await ensureBatchContextLoaded(batchContext, userId);
  }
  let row = client || (batchContext?.clientById ? batchContext.clientById.get(Number(clientId)) || null : null);
  const resolvedMemberIds = memberIds || batchContext?.memberIds || null;
  const cid = Number(clientId || client?.id) || 0;

  if (!row && cid && !batchContext?.clientById) {
    row = await Client.findById(cid, { includeSensitive });
  }
  if (!row) {
    return { ok: false, status: 404, message: 'Client not found', client: null };
  }

  if (roleNorm === 'super_admin') {
    return { ok: true, client: row, isAssignedClinician: false, hasAgencyAccess: true };
  }

  // Dedicated QA Auditor: strictly limited to Agency 450 synthetic clients (read-only enforced by qaAuditorBoundary).
  if (roleNorm === 'qa_auditor') {
    if (Number(row.agency_id) === 450) {
      return { ok: true, client: row, isAssignedClinician: false, hasAgencyAccess: true };
    }
    return { ok: false, status: 403, message: 'QA Auditor access is restricted exclusively to Agency ID 450.', client: row };
  }

  // When checking overview membership in a batch for non-clinician staff roles,
  // agency/org scope membership is both necessary and sufficient (provider
  // caseload assignment cannot grant or deny access for those roles).
  if (batchContext && !CLINICIAN_ROLES.has(roleNorm) && !PROVIDER_ASSIGNMENT_ROLES.has(roleNorm)) {
    const hasScope = await userHasClientScopeMembership({ userId, client: row, memberIds: resolvedMemberIds });
    if (!hasScope) {
      return {
        ok: false,
        status: 403,
        message: 'You do not have access to this client',
        client: row
      };
    }
    return { ok: true, client: row, isAssignedClinician: false, hasAgencyAccess: true };
  }

  const isAssigned = await providerHasAssignedClientAccess({
    userId,
    clientId: row.id,
    client: row
  });

  // Caseload assignment is authoritative for clinicians — do not also require
  // matching user_agencies (school vs parent-agency mismatch is common).
  if (CLINICIAN_ROLES.has(roleNorm) && isAssigned) {
    return {
      ok: true,
      client: row,
      isAssignedClinician: true,
      hasAgencyAccess: await userHasClientScopeMembership({ userId, client: row, memberIds: resolvedMemberIds })
    };
  }

  const hasScope = await userHasClientScopeMembership({ userId, client: row, memberIds: resolvedMemberIds });
  if (!hasScope) {
    return {
      ok: false,
      status: 403,
      message: 'You do not have access to this client',
      client: row
    };
  }

  if (PROVIDER_ASSIGNMENT_ROLES.has(roleNorm) && !isAssigned) {
    return {
      ok: false,
      status: 403,
      message: 'Assigned provider access is required for this client',
      client: row
    };
  }

  return {
    ok: true,
    client: row,
    isAssignedClinician: isAssigned,
    hasAgencyAccess: true
  };
}
