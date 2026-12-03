import User from '../models/User.model.js';

export function readConversaAgencyScopes(raw) {
  const invalid = () => Object.assign(new Error('Invalid Messages organization scope.'), { status: 400 });
  let scopes;
  try { scopes = typeof raw === 'string' ? JSON.parse(raw) : null; }
  catch { throw invalid(); }
  if (!Array.isArray(scopes) || !scopes.length || scopes.length > 100) throw invalid();
  const ids = new Set();
  for (const scope of scopes) {
    if (!scope || !Number.isSafeInteger(scope.agencyId) || scope.agencyId < 1 || ids.has(scope.agencyId)
        || (scope.inboxId != null && (!Number.isSafeInteger(scope.inboxId) || scope.inboxId < 1))
        || (scope.includeGlobal != null && typeof scope.includeGlobal !== 'boolean')
        || (scope.cursor != null && (typeof scope.cursor !== 'string' || scope.cursor.length > 2048))) throw invalid();
    ids.add(scope.agencyId);
  }
  return scopes;
}

export async function conversaAgencyMemberships(userId, previewAgencyId = null) {
  const ids = (await User.getAgencies(userId) || []).map(agency => Number(agency.id));
  return new Set(previewAgencyId == null ? ids : ids.filter(id => id === Number(previewAgencyId)));
}

// Keep the worker count bounded even when a workspace has many memberships.
// Canceling navigation stops future agency reads. Only successful, authorized
// results carry content, and one failed agency does not discard the others.
export async function readConversaAgencies({ scopes, userId, res, memberships = null, previewAgencyId = null }, load) {
  memberships ||= await conversaAgencyMemberships(userId, previewAgencyId);
  if (!scopes.some(scope => memberships.has(scope.agencyId))) {
    throw Object.assign(new Error('Messages organization access required.'), { status: 403 });
  }
  const results = new Array(scopes.length);
  let next = 0;
  let includeGlobal = previewAgencyId == null;
  await Promise.all(Array.from({ length: Math.min(scopes.length, 2) }, async () => {
    while (!res.destroyed && next < scopes.length) {
      const index = next++;
      const scope = scopes[index];
      const { agencyId } = scope;
      if (!memberships.has(agencyId)) {
        results[index] = { agencyId, inaccessible: true };
        continue;
      }
      const global = includeGlobal && scope.includeGlobal !== false;
      if (global) includeGlobal = false;
      try {
        results[index] = { ...(await load(scope, global)), agencyId };
      } catch (error) {
        results[index] = [401, 403, 404].includes(Number(error.status))
          ? { agencyId, inaccessible: true } : { agencyId, unavailable: true };
        if (!res.destroyed) console.warn('[Conversa read] Agency read failed', { agencyId, code: error.code || error.status || 'read_failed' });
      }
    }
  }));
  return results;
}
