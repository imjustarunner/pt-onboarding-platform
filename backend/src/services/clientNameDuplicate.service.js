import pool from '../config/database.js';
import { flaggedClientIdsFromGroups, groupClientsByFirstLastName, schoolChartOrganizationIds } from '../utils/clientNameDuplicate.js';

// Shared projection for the directory, merge preview and transactional reread.
export const schoolDuplicateChartColumns = `
  (SELECT GROUP_CONCAT(DISTINCT sa.organization_id ORDER BY sa.organization_id)
     FROM client_organization_assignments sa JOIN agencies school ON school.id=sa.organization_id
     WHERE sa.client_id=c.id AND sa.is_active=1 AND school.organization_type='school') AS school_organization_ids,
  (SELECT h.to_value FROM client_status_history h
     WHERE h.client_id=c.id AND h.field_changed='merged_into_client'
     ORDER BY h.id DESC LIMIT 1) AS merged_into_client_id`;

export async function findNameDuplicateGroups({
  agencyIds = [],
  agencyId = null,
  organizationId = null,
  includeArchived = true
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
      ${schoolDuplicateChartColumns},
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
    sql += ` AND (UPPER(COALESCE(c.status, '')) <> 'ARCHIVED'
      OR c.client_type='school' OR org.organization_type='school'
      OR EXISTS(SELECT 1 FROM client_organization_assignments sa JOIN agencies school ON school.id=sa.organization_id
        WHERE sa.client_id=c.id AND sa.is_active=1 AND school.organization_type='school'))`;
  }
  sql += ' ORDER BY c.id ASC';

  const [rows] = await pool.execute(sql, agencyIds);
  const groups = groupClientsByFirstLastName((rows || []).filter(row => !row.merged_into_client_id))
    .filter(({ members }) => members.some(member =>
      (!agencyId || Number(member.agency_id) === agencyId)
      && (!organizationId || Number(member.organization_id) === organizationId || schoolChartOrganizationIds(member).includes(organizationId))))
    .filter(({ members }) => new Set(members.map(row=>Number(row.agency_id))).size<members.length || !members[0].identity_id || members.some(member => member.identity_id !== members[0].identity_id))
    .map(group => ({
      ...group,
      members: group.members.map(({ identity_id, merged_into_client_id, school_organization_ids, ...member }) => ({
        ...member,
        has_school_assignment: Boolean(school_organization_ids),
        inactiveMergeEligible: true
      }))
    }));
  return {
    groups,
    groupCount: groups.length,
    clientCount: flaggedClientIdsFromGroups(groups).size
  };
}
