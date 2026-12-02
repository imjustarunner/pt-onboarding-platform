import pool from '../config/database.js';

const fail = (status, message) => Object.assign(new Error(message), { status });

/** Remove a program affiliation while retaining the agency's care and provider. */
export async function removeClientProgram({ clientId, agencyId, organizationId, actorUserId }, db = pool) {
  if (Number(organizationId) === Number(agencyId)) throw fail(400, 'Keep the client’s agency membership. Remove a linked program instead.');
  const connection = await db.getConnection();
  try {
    await connection.beginTransaction();
    const [[chart]] = await connection.execute('SELECT id,agency_id,organization_id,provider_id FROM clients WHERE id=? AND agency_id=? FOR UPDATE', [clientId, agencyId]);
    if (!chart) throw fail(404, 'Client not found in this agency.');
    const [[program]] = await connection.execute(`SELECT a.id FROM agencies a WHERE a.id=? AND a.organization_type='program'
      AND (a.id=? OR EXISTS(SELECT 1 FROM organization_affiliations oa WHERE oa.organization_id=a.id AND oa.agency_id=? AND oa.is_active=1))`,
    [organizationId, agencyId, agencyId]);
    if (!program) throw fail(404, 'Program not found in this agency.');
    const [[affiliation]] = await connection.execute('SELECT is_active,is_primary FROM client_organization_assignments WHERE client_id=? AND organization_id=? FOR UPDATE', [clientId, organizationId]);
    const primary = Number(chart.organization_id) === Number(organizationId);
    // Unique keys include organization_id. Retain both existing service IDs
    // when an agency-level service also exists, so appointments keep their links.
    const [services] = await connection.execute('SELECT id,service_kind,provider_user_id FROM client_service_enrollments WHERE client_id=? AND agency_id=? AND organization_id=? AND is_active=1 FOR UPDATE', [clientId, agencyId, organizationId]);
    if (!primary && Number(affiliation?.is_active) !== 1 && !services.length) {
      await connection.commit();
      return { ok: true, alreadyRemoved: true };
    }
    for (const service of services) {
      const [existing] = await connection.execute(`SELECT organization_id FROM client_service_enrollments
        WHERE client_id=? AND agency_id=? AND service_kind=? AND provider_user_id=? AND organization_id IN (0,?) FOR UPDATE`,
      [clientId, agencyId, service.service_kind, service.provider_user_id, agencyId]);
      const used = new Set(existing.map(row => Number(row.organization_id)));
      const target = [0, agencyId].find(id => !used.has(id));
      if (target === undefined) throw fail(409, 'This provider has multiple agency-level copies of this service. Review those service assignments before removing the program.');
      await connection.execute('UPDATE client_service_enrollments SET organization_id=?,updated_by_user_id=? WHERE id=?', [target, actorUserId, service.id]);
    }
    await connection.execute('UPDATE client_organization_assignments SET is_active=0,is_primary=0,updated_at=CURRENT_TIMESTAMP WHERE client_id=? AND organization_id=?', [clientId, organizationId]);
    // Roster rows concern the program. The agency service and chart provider
    // retain their identities and do not consume a school weekday slot.
    await connection.execute('UPDATE client_provider_assignments SET is_active=0,is_primary=0,updated_by_user_id=? WHERE client_id=? AND organization_id=? AND is_active=1', [actorUserId, clientId, organizationId]);
    if (primary) {
      const [[other]] = await connection.execute(`SELECT coa.organization_id,a.organization_type FROM client_organization_assignments coa
        JOIN agencies a ON a.id=coa.organization_id WHERE coa.client_id=? AND coa.is_active=1 AND coa.organization_id<>?
        AND EXISTS(SELECT 1 FROM organization_affiliations oa WHERE oa.organization_id=a.id AND oa.agency_id=? AND oa.is_active=1)
        ORDER BY coa.is_primary DESC,coa.organization_id LIMIT 1`, [clientId, organizationId, agencyId]);
      const target = Number(other?.organization_id) || agencyId;
      await connection.execute(`UPDATE clients SET organization_id=?,client_type=IF(client_type='school' AND ?<>'school','clinical',client_type),
        updated_by_user_id=? WHERE id=? AND agency_id=?`, [target, other?.organization_type || 'agency', actorUserId, clientId, agencyId]);
      if (other) await connection.execute('UPDATE client_organization_assignments SET is_primary=1 WHERE client_id=? AND organization_id=? AND is_active=1', [clientId, target]);
    }
    await connection.execute(`INSERT INTO client_status_history(client_id,changed_by_user_id,field_changed,from_value,to_value,note)
      VALUES(?,?,'program_affiliation',?,'removed',?)`, [clientId, actorUserId, String(organizationId), 'Program removed. Agency services and provider assignments retained.']);
    await connection.commit();
    return { ok: true, servicesRetained: services.length };
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally { connection.release(); }
}
