// Business-location metadata only. No clients, sessions, secrets or credentials.
export async function officeLocationAudit(db, agencyIds) {
  const marks = agencyIds.map(() => '?').join(',');
  const [offices] = await db.execute(`SELECT DISTINCT o.id,o.name,o.street_address,o.city,o.state,o.postal_code,
    o.physical_office_location_id,
    (SELECT COUNT(*) FROM office_rooms r WHERE r.location_id=o.id AND r.is_active=1) AS active_rooms
    FROM office_locations o JOIN office_location_agencies a ON a.office_location_id=o.id
    WHERE a.agency_id IN (${marks}) AND o.is_active=1 ORDER BY o.id`, agencyIds);
  const [settings] = await db.execute(`SELECT l.id,l.agency_id,l.name,l.place_of_service,l.school_organization_id,
    l.billing_office_location_id,COALESCE(o.physical_office_location_id,o.id) AS physical_office_location_id
    FROM agency_service_locations l LEFT JOIN office_locations o ON o.id=l.billing_office_location_id
    WHERE l.agency_id IN (${marks}) AND l.is_active=1 ORDER BY l.agency_id,l.id`, agencyIds);
  const groups = new Map();
  for (const row of offices) {
    if (row.physical_office_location_id || !row.street_address) continue;
    const key = [row.street_address, row.city, row.state, row.postal_code].map(value => String(value || '').toLowerCase().replace(/[^a-z0-9]/g, '')).join('|');
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(Number(row.id));
  }
  return { offices, serviceLocations: settings, possibleDuplicatePhysicalOffices: [...groups.values()].filter(ids => ids.length > 1) };
}
