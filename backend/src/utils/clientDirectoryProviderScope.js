/** Match the existing provider/provider_plus chart access boundary in directories. */
export function clientDirectoryProviderScope(user, query = {}) {
  const ownCaseload = query.caseload === 'mine';
  const role = String(user?.role || '').toLowerCase();
  const requiresOwnAssignment = ownCaseload || ['provider', 'provider_plus'].includes(role);
  if (!requiresOwnAssignment) return { ownCaseload, providerId: query.provider_id };
  const userId = Number(user?.id);
  if (!Number.isSafeInteger(userId) || userId <= 0) {
    throw Object.assign(new Error('An authenticated provider identity is required for this client list.'), { status: 403 });
  }
  // Omitting, clearing, or substituting a browser filter cannot broaden scope.
  return { ownCaseload, providerId: userId };
}
