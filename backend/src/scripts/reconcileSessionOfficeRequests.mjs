// Separate release coordinator tool. Dry-run by default, no impersonated user.
const args = process.argv.slice(2);
if (args.includes('--help')) {
  console.log('Usage: node src/scripts/reconcileSessionOfficeRequests.mjs --agency-ids=2,6 [--request-ids=79,80] [--apply]\nAudits business locations and checks pending client-session room requests. Use --request-ids to limit reconciliation to reviewed calendar request IDs. Additional office-time requests remain in their existing process. --apply retains original dates and uses the available-office-auto-approval system actor; no human signing identity.');
  process.exit(0);
}
const scope = args.find(arg => arg.startsWith('--agency-ids='))?.slice(13);
const requestScope = args.find(arg => arg.startsWith('--request-ids='))?.slice(14);
const validScope = value => /^[1-9]\d*(,[1-9]\d*)*$/.test(value) && value.split(',').every(id => Number.isSafeInteger(Number(id)));
if (!scope || !validScope(scope) || (requestScope !== undefined && !validScope(requestScope)) ||
  args.filter(arg => arg.startsWith('--agency-ids=')).length !== 1 ||
  args.filter(arg => arg.startsWith('--request-ids=')).length > 1 ||
  args.some(arg => arg !== '--apply' && !arg.startsWith('--agency-ids=') && !arg.startsWith('--request-ids='))) {
  throw new Error('Provide an explicit --agency-ids=2,6 scope. See --help.');
}
const agencyIds = [...new Set(scope.split(',').map(Number))];
const requestIds = requestScope === undefined ? null : [...new Set(requestScope.split(',').map(Number))];
const apply = args.includes('--apply');
process.env.SKIP_DB_CONNECT = '1';
const { default: db } = await import('../config/database.js');
try {
  const { officeLocationAudit } = await import('../services/officeLocationAudit.service.js');
  console.log(JSON.stringify({ mode: apply ? 'apply' : 'dry-run', agencyIds, requestIds, locationAudit: await officeLocationAudit(db, agencyIds) }));
  const { autoApproveOfficeRequest } = await import('../services/officeAutomaticApproval.service.js');
  const { listPendingSessionOfficeRequests } = await import('../services/pendingSessionOfficeRequests.service.js');
  const pending = await listPendingSessionOfficeRequests(db, { agencyIds, requestIds });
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
  console.log(JSON.stringify({ complete: true, mode: apply ? 'apply' : 'dry-run', agencyIds, requestIds, counts,
    actor: 'available-office-auto-approval', humanActorUserId: null }));
  if (counts.conflicts || counts.failures) process.exitCode = 2;
} finally {
  await db.end();
  const { default: clinicalDb } = await import('../config/clinicalDatabase.js');
  await clinicalDb.end();
}
