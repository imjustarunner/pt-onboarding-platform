// Read-only candidates for the release coordinator's explicit reconciliation.
// No names/client details, credential issuance, or decisions happen here.
export async function listPendingSessionOfficeRequests(db, { agencyIds, requestIds = null }) {
  const validIds = values => Array.isArray(values) && values.length > 0 &&
    values.every(value => Number.isSafeInteger(value) && value > 0);
  if (!validIds(agencyIds) || (requestIds !== null && !validIds(requestIds))) {
    throw new Error('Explicit positive agency IDs and, when supplied, request IDs are required.');
  }
  const ids = [...new Set(agencyIds)];
  const requests = requestIds === null ? null : [...new Set(requestIds)];
  const [rows] = await db.execute(`SELECT DISTINCT r.id,r.office_location_id,r.requested_provider_id,
    NULLIF(CAST(JSON_UNQUOTE(JSON_EXTRACT(r.session_context_json,'$.agencyId')) AS UNSIGNED),0) AS agency_id
    FROM office_booking_requests r JOIN office_location_agencies a ON a.office_location_id=r.office_location_id
    WHERE a.agency_id IN (${ids.map(() => '?')}) AND r.status='PENDING'
      AND r.request_type IN ('PROVIDER_REQUEST','INTAKE_REQUEST')
      AND (r.client_id > 0 OR CAST(JSON_UNQUOTE(JSON_EXTRACT(r.session_context_json,'$.appointmentId')) AS UNSIGNED)>0
        OR NULLIF(NULLIF(TRIM(JSON_UNQUOTE(JSON_EXTRACT(r.session_context_json,'$.appointmentSeriesId'))),'null'),'') IS NOT NULL)
      ${requests ? `AND r.id IN (${requests.map(() => '?')})` : ''}
    ORDER BY r.id`, [...ids, ...(requests || [])]);
  // The office can be shared by tenants. A saved session tenant must also be in
  // the approved scope; the automatic actor checks provider membership again.
  return rows.filter(row => !row.agency_id || ids.includes(Number(row.agency_id)));
}
