// Separate release coordinator tool. Dry-run by default, no impersonated user.
const args = process.argv.slice(2);
if (args.includes('--help')) {
  console.log('Usage: node src/scripts/reconcileSessionOfficeRequests.mjs --agency-ids=2,6 [--apply]\nAudits business locations and checks pending client-session room requests. Additional office-time requests remain in their existing process. --apply retains original dates and uses the available-office-auto-approval system actor; no human signing identity.');
  process.exit(0);
}
const scope = args.find(arg => arg.startsWith('--agency-ids='))?.slice(13);
if (!scope || !/^[1-9]\d*(,[1-9]\d*)*$/.test(scope) || args.some(arg => arg !== '--apply' && !arg.startsWith('--agency-ids='))) {
  throw new Error('Provide an explicit --agency-ids=2,6 scope. See --help.');
}
const agencyIds = [...new Set(scope.split(',').map(Number))];
const apply = args.includes('--apply');
process.env.SKIP_DB_CONNECT = '1';
const { default: db } = await import('../config/database.js');
try {
  const { officeLocationAudit } = await import('../services/officeLocationAudit.service.js');
  console.log(JSON.stringify({ mode: apply ? 'apply' : 'dry-run', agencyIds, locationAudit: await officeLocationAudit(db, agencyIds) }));
  const { autoApproveOfficeRequest } = await import('../services/officeAutomaticApproval.service.js');
  const [pending] = await db.execute(`SELECT DISTINCT r.id,r.office_location_id,r.requested_provider_id,
    CAST(JSON_UNQUOTE(JSON_EXTRACT(r.session_context_json,'$.agencyId')) AS UNSIGNED) AS agency_id
    FROM office_booking_requests r JOIN office_location_agencies a ON a.office_location_id=r.office_location_id
    WHERE a.agency_id IN (${agencyIds.map(() => '?')}) AND r.status='PENDING'
      AND r.request_type IN ('PROVIDER_REQUEST','INTAKE_REQUEST')
      AND (r.client_id IS NOT NULL OR JSON_EXTRACT(r.session_context_json,'$.appointmentId')>0
        OR JSON_UNQUOTE(JSON_EXTRACT(r.session_context_json,'$.appointmentSeriesId')) IS NOT NULL)
    ORDER BY r.id`, agencyIds);
  const counts = { checked: 0, approved: 0, eligible: 0, conflicts: 0, failures: 0 };
  for (const row of pending) {
    // Cross-agency client bookings require their saved agency scope. Never guess
    // a tenant when the physical office is shared.
    if (row.agency_id && !agencyIds.includes(Number(row.agency_id))) continue;
    try {
      const outcome = await autoApproveOfficeRequest({ source: 'booking', id: row.id, providerId: row.requested_provider_id,
        officeId: row.office_location_id, authorizedAgencyIds: agencyIds, agencyId: row.agency_id || null, preservePast: true, suppressNotices: true, dryRun: !apply });
      counts.checked++; if (outcome.approved) counts.approved++; else if (outcome.eligible) counts.eligible++; else counts.conflicts++;
      console.log(JSON.stringify({ requestKey: `booking:${row.id}`, ...outcome, result: outcome.result ? { ok: outcome.result.ok, warning: outcome.result.warning || null } : undefined }));
    } catch (error) {
      counts.checked++; counts.failures++;
      console.log(JSON.stringify({ requestKey: `booking:${row.id}`, failed: true, code: error.code || null, message: error.message }));
    }
  }
  console.log(JSON.stringify({ complete: true, mode: apply ? 'apply' : 'dry-run', counts,
    actor: 'available-office-auto-approval', humanActorUserId: null }));
  if (counts.conflicts || counts.failures) process.exitCode = 2;
} finally {
  await db.end();
  const { default: clinicalDb } = await import('../config/clinicalDatabase.js');
  await clinicalDb.end();
}
