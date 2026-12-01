import pool from '../config/database.js';
import { clientServiceAssignmentSql } from '../utils/clientServiceAssignmentSql.js';
import { requireClientAccountSupport } from './clientAccountSupportAccess.service.js';

const providerRoles = new Set(['provider', 'provider_plus', 'intern', 'intern_plus', 'clinical_practice_assistant']);

// Chart membership alone does not let someone see a family's phones or record
// consent. Providers need a current assignment in the requested care agency.
export async function requireStaffTextConsentAccess(user, clientId, agencyId = null, db = pool) {
  const role = String(user?.role || '').toLowerCase();
  if (!providerRoles.has(role)) return requireClientAccountSupport(user, clientId, agencyId, db);
  const uid = Number(user?.id), cid = Number(clientId);
  const selected = agencyId == null ? null : Number(agencyId);
  if (![uid, cid, ...(selected == null ? [] : [selected])].every(id => Number.isSafeInteger(id) && id > 0)) {
    throw Object.assign(new Error('Choose an assigned client and agency.'), { status: 403 });
  }
  const service = clientServiceAssignmentSql({ providerId: uid, agencyAlias: 'a' });
  // Correlate the active service to the requested agency. Legacy school and
  // primary assignments belong to the chart's primary agency only.
  const [[client]] = await db.execute(`SELECT c.id,a.id AS agency_id,c.organization_id,c.client_type
    FROM clients c JOIN agencies a ON a.id=COALESCE(?,c.agency_id)
    WHERE c.id=? AND a.is_active=1 AND COALESCE(a.is_archived,0)=0
      AND (a.id=c.agency_id OR EXISTS (SELECT 1 FROM client_agency_assignments ca
        WHERE ca.client_id=c.id AND ca.agency_id=a.id AND ca.is_active=1))
      AND (${service.sql} OR (a.id=c.agency_id AND (c.provider_id=? OR EXISTS (
        SELECT 1 FROM client_provider_assignments p WHERE p.client_id=c.id AND p.provider_user_id=?
          AND p.is_active=1 AND p.organization_id IN (c.agency_id,c.organization_id))))) LIMIT 1`,
  [selected,cid,...service.params,uid,uid]);
  if (!client) throw Object.assign(new Error('A current provider assignment is required for this client and agency.'), { status: 403 });
  return client;
}
