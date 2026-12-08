// Only an evaluated policy decision gets this type. An unavailable profile
// lookup can also fail closed with a 403, but retains its operational error.
export class AgencyScopeDenial extends Error {
  constructor(reason, scopeSource) {
    super('You do not have active access to this company.');
    this.status = 403;
    this.code = 'AGENCY_ACCESS_REQUIRED';
    this.reason = reason;
    this.scopeSource = scopeSource;
  }
}

export function logAgencyScopeDenial(error, req) {
  if (!(error instanceof AgencyScopeDenial)) return false;
  // Diagnostic correlation only. Never copy an arbitrary header into logs.
  const traceId = /^([0-9a-f]{32})(?:\/\d{1,20})?(?:;o=[01])?$/i.exec(req.get?.('x-cloud-trace-context'))?.[1];
  console.info(JSON.stringify({
    severity: 'WARNING',
    event: 'agency_scope_denied',
    code: error.code,
    status: error.status,
    reason: error.reason,
    scopeSource: error.scopeSource,
    ...(traceId && { traceId: traceId.toLowerCase() }),
    requestId: req.evidenceContext?.requestId
  }));
  return true;
}
