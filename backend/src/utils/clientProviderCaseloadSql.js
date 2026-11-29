import { clientServiceAssignmentSql } from './clientServiceAssignmentSql.js';

/** Legacy chart assignments belong to the owning practice; services can use a shared chart. */
export function clientProviderCaseloadSql({ agencyId, providerId }) {
  const service = clientServiceAssignmentSql({ agencyId, providerId });
  return {
    sql: `((c.agency_id=? AND (c.provider_id=? OR EXISTS (
      SELECT 1 FROM client_provider_assignments ca
      WHERE ca.client_id=c.id AND ca.provider_user_id=? AND ca.is_active=1))) OR ${service.sql})`,
    params: [agencyId, providerId, providerId, ...service.params]
  };
}
