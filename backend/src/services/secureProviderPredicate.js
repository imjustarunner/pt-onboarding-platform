// Shared by the historical secure reader and its collection predicate.
export const currentSecureProviderSql = `LOWER(u.status) IN ('active', 'active_employee','ehr_only') AND u.is_active=1 AND COALESCE(u.is_archived,0)=0
       AND u.terminated_at IS NULL AND (u.status_expires_at IS NULL OR u.status_expires_at>UTC_TIMESTAMP())
       AND u.role IN ('provider','provider_plus','intern','intern_plus','clinician','therapist','supervisor','clinical_practice_assistant','admin','super_admin')`;

// Expressions supplied by the two code-owned SQL statements.
export function assignedLegacyProviderSql(providerId, clientId) {
  return `((u.id = ${providerId} AND NOT EXISTS(SELECT 1 FROM client_provider_assignments ended WHERE ended.client_id=${clientId} AND ended.provider_user_id=u.id))
        OR u.id IN (SELECT provider_user_id FROM client_provider_assignments WHERE client_id = ${clientId} AND is_active = 1))`;
}
