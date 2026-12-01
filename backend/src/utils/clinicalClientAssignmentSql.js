import { clientServiceAssignmentSql } from './clientServiceAssignmentSql.js';

/**
 * Clinical caseload access includes current counseling service assignments as
 * well as the existing primary/provider-day assignments. Callers must still
 * authorize the actor's role and the client's membership in the selected agency.
 * A learning/consultation assignment alone never grants clinical record access.
 */
export function clinicalClientAssignmentSql({ providerId, agencyId = null, clientAlias = 'c', sameClientAgency = false }) {
  const service = clientServiceAssignmentSql({
    providerId, agencyId, clientAlias, serviceKind: 'counseling', sameClientAgency
  });
  return {
    sql: `(${clientAlias}.provider_id=? OR EXISTS (
      SELECT 1 FROM client_provider_assignments clinical_assignment
      WHERE clinical_assignment.client_id=${clientAlias}.id
        AND clinical_assignment.provider_user_id=? AND clinical_assignment.is_active=1
    ) OR ${service.sql})`,
    params: [providerId, providerId, ...service.params]
  };
}
