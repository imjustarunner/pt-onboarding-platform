import pool from '../config/database.js';

// Legacy tables use different collations. Normalize UNION text projections
// without changing participant/agency filters or altering stored values.
const unionText = expression => `CONVERT(${expression} USING utf8mb4) COLLATE utf8mb4_unicode_ci`;

// Every entry is tied to this participant and agency. Staff and guardians authorize the chart separately.
export async function programParticipation(clientId, agencyId, db=pool) {
  const [rows] = await db.execute(`SELECT ${unionText("'event'")} AS kind, e.id, ${unionText('e.title')} AS name, ${unionText('e.registration_audience')} AS audience, e.medicaid_eligible,
      ${unionText(`CASE WHEN COALESCE(e.is_active,1)=0 OR m.is_active=0 THEN 'past'
        WHEN COALESCE((SELECT MAX(d.ends_at) FROM company_event_session_dates d WHERE d.company_event_id=e.id),e.ends_at)<NOW()
        AND COALESCE(DATE(JSON_UNQUOTE(JSON_EXTRACT(e.recurrence_json,'$.untilDate'))),DATE(e.ends_at))<CURRENT_DATE THEN 'past'
        ELSE 'current' END`)} AS period
    FROM company_event_clients m JOIN company_events e ON e.id=m.company_event_id AND e.agency_id=m.agency_id
    WHERE m.client_id=? AND m.agency_id=?
    UNION
    SELECT ${unionText("'event'")},e.id,${unionText('e.title')},${unionText('e.registration_audience')},e.medicaid_eligible,
      ${unionText("IF(COALESCE(e.is_active,1)=0 OR g.end_date<CURRENT_DATE,'past','current')")}
    FROM skills_group_clients m JOIN skills_groups g ON g.id=m.skills_group_id JOIN company_events e ON e.id=g.company_event_id AND e.agency_id=g.agency_id
    WHERE m.client_id=? AND g.agency_id=? AND NOT EXISTS (SELECT 1 FROM company_event_clients ec WHERE ec.company_event_id=e.id AND ec.client_id=m.client_id)
    UNION
    SELECT ${unionText("'class'")},k.id,${unionText('k.class_name')},${unionText('k.registration_audience')},k.medicaid_eligible,
      ${unionText("IF(m.membership_status IN ('removed','completed') OR k.status IN ('closed','archived') OR k.ends_at<NOW(),'past','current')")}
    FROM learning_class_client_memberships m JOIN learning_program_classes k ON k.id=m.learning_class_id
    JOIN clients c ON c.id=m.client_id JOIN agencies o ON o.id=k.organization_id
    WHERE m.client_id=? AND c.agency_id=? AND o.organization_type IN ('agency','clinical','program','school','learning')
      AND (k.organization_id=c.agency_id OR EXISTS (SELECT 1 FROM organization_affiliations oa WHERE oa.organization_id=k.organization_id AND oa.agency_id=c.agency_id))
    UNION
    SELECT ${unionText('h.kind')},h.offering_id,${unionText('h.name')},${unionText('h.audience')},0,${unionText("'past'")}
    FROM client_program_past_participants h WHERE h.client_id=? AND h.agency_id=?
    UNION
    SELECT ${unionText("'program'")},h.organization_id,${unionText('h.organization_name')},${unionText("'unclassified'")},0,${unionText("'past'")}
    FROM client_program_retirement_history h WHERE h.client_id=? AND h.agency_id=?
    UNION
    SELECT ${unionText("'program'")},o.id,${unionText('o.name')},${unionText("'unclassified'")},0,${unionText("IF(m.is_active=1,'current','past')")}
    FROM client_organization_assignments m JOIN agencies o ON o.id=m.organization_id AND o.organization_type='program'
    JOIN clients c ON c.id=m.client_id WHERE m.client_id=? AND c.agency_id=?
      AND (c.organization_id=o.id OR EXISTS (SELECT 1 FROM organization_affiliations oa WHERE oa.agency_id=c.agency_id AND oa.organization_id=o.id))
    ORDER BY period,name`,Array.from({length:6},()=>[clientId,agencyId]).flat());
  const unique = new Map();
  for (const row of rows) {
    const key=`${row.kind}/${row.id}/${row.period}`;
    if (!unique.has(key) || Number(row.medicaid_eligible)) unique.set(key,row);
  }
  return [...unique.values()];
}
