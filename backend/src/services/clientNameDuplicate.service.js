import pool from '../config/database.js';
import { flaggedClientIdsFromGroups, groupClientsByFirstLastName } from '../utils/clientNameDuplicate.js';

export async function findNameDuplicateGroups({
  agencyIds = [],
  agencyId = null,
  organizationId = null,
  includeArchived = false
} = {}) {
  if (!agencyIds.length) {
    return { groups: [], groupCount: 0, clientCount: 0 };
  }

  let sql = `
    SELECT
      c.id,
      c.full_name,
      c.initials,
      c.identifier_code,
      c.date_of_birth,
      c.status,
      c.client_type,
      c.client_status_id,
      cs.label AS client_status_label,
      cs.status_key AS client_status_key,
      c.organization_id,
      org.name AS organization_name,
      org.slug AS organization_slug,
      org.organization_type,
      c.agency_id,
      a.name AS agency_name,
      c.provider_id,
      TRIM(CONCAT(COALESCE(p.first_name, ''), ' ', COALESCE(p.last_name, ''))) AS provider_name,
      c.grade,
      c.school_year,
      c.created_at,
      c.submission_date,
      c.updated_at,
      identity.identity_id
    FROM clients c
    LEFT JOIN agencies org ON org.id = c.organization_id
    LEFT JOIN agencies a ON a.id = c.agency_id
    LEFT JOIN users p ON p.id = c.provider_id
    LEFT JOIN client_statuses cs ON cs.id = c.client_status_id
    LEFT JOIN client_chart_identity_members identity ON identity.client_id = c.id
    WHERE c.agency_id IN (${agencyIds.map(() => '?').join(',')})
      AND (NULLIF(TRIM(c.full_name), '') IS NOT NULL
        OR NULLIF(TRIM(c.initials), '') IS NOT NULL)
  `;
  if (!includeArchived) {
    sql += ` AND UPPER(COALESCE(c.status, '')) <> 'ARCHIVED'`;
  }
  sql += ' ORDER BY c.id ASC';

  const [rows] = await pool.execute(sql, agencyIds);
  const groups = groupClientsByFirstLastName(rows || [])
    .filter(({ members }) => members.some(member =>
      (!agencyId || Number(member.agency_id) === agencyId)
      && (!organizationId || Number(member.organization_id) === organizationId)))
    .filter(({ members }) => !members[0].identity_id || members.some(member => member.identity_id !== members[0].identity_id))
    .map(group => ({
      ...group,
      members: group.members.map(({ identity_id, ...member }) => member)
    }));
  return {
    groups,
    groupCount: groups.length,
    clientCount: flaggedClientIdsFromGroups(groups).size
  };
}
