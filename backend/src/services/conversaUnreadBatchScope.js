// Preserve the global partition anchor selected by the original per-org reader.
// A global inbox attached to a tenant conversation (or the reverse) requires
// the legacy per-org classification. Different non-null tenant ids are a data
// scope anomaly, not an authorization grant.
export const UNREAD_BATCH_LEGACY_REQUIRED = 'CONVERSA_UNREAD_BATCH_LEGACY_REQUIRED';
export const UNREAD_BATCH_SCOPE_MISMATCH = 'CONVERSA_UNREAD_BATCH_SCOPE_MISMATCH';
const fault = code => Object.assign(new Error('Unread scope requires review.'), { code });

export function planUnreadBatchScope(authorizedIds, rows, includeGlobal) {
  const ids = [...new Set(authorizedIds.map(Number).filter(n => Number.isSafeInteger(n) && n > 0))].sort((a,b)=>a-b);
  if (!ids.length || !rows.length) return { agencyIds: [], includeGlobal: false };
  if (rows.some(row => Number(row.cross_tenant_mailbox) === 1)) throw fault(UNREAD_BATCH_SCOPE_MISMATCH);
  if (rows.some(row => Number(row.cross_global_mailbox) === 1)) throw fault(UNREAD_BATCH_LEGACY_REQUIRED);
  const hasGlobal = includeGlobal && rows.some(row => row.agency_id == null);
  const active = new Set(rows.filter(row => row.agency_id != null).map(row => Number(row.agency_id)).filter(aid => ids.includes(aid)));
  if (hasGlobal) active.add(ids[0]);
  return { agencyIds: [...active].sort((a,b)=>a-b), includeGlobal: hasGlobal };
}

// The batch can fail authorization for a whole operation, not just one org.
// Re-run the existing per-org current authorization checks, never count an
// unexplained aggregate denial as an authoritative zero for every org.
export function needsUnreadLegacyReader(error) {
  return error?.code === UNREAD_BATCH_LEGACY_REQUIRED || [401,403,404].includes(Number(error?.status));
}
