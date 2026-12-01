import pool from '../config/database.js';

class AgencyServiceLocation {
  static async listByAgency(agencyId, { includeInactive = false } = {}) {
    const [rows] = await pool.execute(
      `SELECT l.*,
              o.name AS billing_office_name,
              COALESCE(o.physical_office_location_id, o.id) AS physical_office_location_id,
              physical.name AS physical_office_name,
              o.street_address AS billing_office_street,
              o.city AS billing_office_city,
              o.state AS billing_office_state,
              o.postal_code AS billing_office_postal
       FROM agency_service_locations l
       LEFT JOIN office_locations o ON o.id = l.billing_office_location_id
       LEFT JOIN office_locations physical ON physical.id = COALESCE(o.physical_office_location_id, o.id)
       WHERE l.agency_id = ?
         AND (? = 1 OR l.is_active = 1)
       ORDER BY
         CASE
           WHEN l.place_of_service = '11' THEN 0
           WHEN l.billing_office_location_id IS NOT NULL THEN 1
           WHEN l.place_of_service IN ('02', '10') THEN 2
           ELSE 3
         END,
         l.name ASC`,
      [agencyId, includeInactive ? 1 : 0]
    );
    return rows || [];
  }

  static async findById(id, db = pool) {
    const [rows] = await db.execute(
      `SELECT l.*,
              o.name AS billing_office_name,
              COALESCE(o.physical_office_location_id, o.id) AS physical_office_location_id,
              physical.name AS physical_office_name,
              o.street_address AS billing_office_street,
              o.city AS billing_office_city,
              o.state AS billing_office_state,
              o.postal_code AS billing_office_postal
       FROM agency_service_locations l
       LEFT JOIN office_locations o ON o.id = l.billing_office_location_id
       LEFT JOIN office_locations physical ON physical.id = COALESCE(o.physical_office_location_id, o.id)
       WHERE l.id = ?
       LIMIT 1`,
      [id]
    );
    return rows?.[0] || null;
  }

  static async findByAgencyAndSchool(agencyId, schoolOrganizationId, db = pool) {
    const sid = Number(schoolOrganizationId || 0);
    if (!agencyId || !sid) return null;
    try {
      const [rows] = await db.execute(
        `SELECT l.*,
                o.name AS billing_office_name
         FROM agency_service_locations l
         LEFT JOIN office_locations o ON o.id = l.billing_office_location_id
         WHERE l.agency_id = ?
           AND l.school_organization_id = ?
           AND l.is_active = 1
         ORDER BY l.id ASC
         LIMIT 1${db !== pool ? ' FOR UPDATE OF l' : ''}`,
        [agencyId, sid]
      );
      return rows?.[0] || null;
    } catch (e) {
      if (e?.code === 'ER_BAD_FIELD_ERROR') return null;
      throw e;
    }
  }

  static async create(payload, db = pool) {
    const {
      agencyId,
      name,
      placeOfService,
      streetAddress = null,
      city = null,
      state = null,
      postalCode = null,
      notes = null,
      requiresCredentialing = false,
      billingOfficeLocationId = null,
      schoolOrganizationId = null,
      createdByUserId = null,
      locationKind = 'custom',
      defaultModifiers = null,
      isProviderVisible = true
    } = payload;
    const schoolOrgId = Number(schoolOrganizationId || 0) || null;
    const kind = String(locationKind || 'custom').trim().slice(0, 32) || 'custom';
    try {
      const [result] = await db.execute(
        `INSERT INTO agency_service_locations
           (agency_id, name, place_of_service, street_address, city, state, postal_code, notes,
            requires_credentialing, billing_office_location_id, school_organization_id, created_by_user_id,
            location_kind, default_modifiers, is_provider_visible)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          agencyId,
          String(name || '').trim(),
          String(placeOfService || '').trim().slice(0, 2),
          streetAddress,
          city,
          state,
          postalCode,
          notes,
          requiresCredentialing ? 1 : 0,
          billingOfficeLocationId,
          schoolOrgId,
          createdByUserId,
          kind,
          defaultModifiers ? String(defaultModifiers).trim().slice(0, 64) : null,
          isProviderVisible ? 1 : 0
        ]
      );
      return this.findById(result.insertId, db);
    } catch (e) {
      if (e?.code !== 'ER_BAD_FIELD_ERROR') throw e;
      try {
        const [result] = await db.execute(
          `INSERT INTO agency_service_locations
             (agency_id, name, place_of_service, street_address, city, state, postal_code, notes,
              requires_credentialing, billing_office_location_id, school_organization_id, created_by_user_id)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            agencyId,
            String(name || '').trim(),
            String(placeOfService || '').trim().slice(0, 2),
            streetAddress,
            city,
            state,
            postalCode,
            notes,
            requiresCredentialing ? 1 : 0,
            billingOfficeLocationId,
            schoolOrgId,
            createdByUserId
          ]
        );
        return this.findById(result.insertId, db);
      } catch (e2) {
        if (e2?.code !== 'ER_BAD_FIELD_ERROR') throw e2;
        const [result] = await db.execute(
          `INSERT INTO agency_service_locations
             (agency_id, name, place_of_service, street_address, city, state, postal_code, notes,
              requires_credentialing, billing_office_location_id, created_by_user_id)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            agencyId,
            String(name || '').trim(),
            String(placeOfService || '').trim().slice(0, 2),
            streetAddress,
            city,
            state,
            postalCode,
            notes,
            requiresCredentialing ? 1 : 0,
            billingOfficeLocationId,
            createdByUserId
          ]
        );
        return this.findById(result.insertId, db);
      }
    }
  }

  static async update(id, updates = {}, db = pool) {
    const map = {
      name: 'name',
      placeOfService: 'place_of_service',
      streetAddress: 'street_address',
      city: 'city',
      state: 'state',
      postalCode: 'postal_code',
      notes: 'notes',
      requiresCredentialing: 'requires_credentialing',
      billingOfficeLocationId: 'billing_office_location_id',
      schoolOrganizationId: 'school_organization_id',
      locationKind: 'location_kind',
      defaultModifiers: 'default_modifiers',
      isProviderVisible: 'is_provider_visible',
      isActive: 'is_active'
    };
    const fields = [];
    const vals = [];
    for (const [k, col] of Object.entries(map)) {
      if (updates[k] === undefined) continue;
      fields.push(`${col} = ?`);
      if (k === 'requiresCredentialing' || k === 'isActive' || k === 'isProviderVisible') {
        vals.push(updates[k] ? 1 : 0);
      } else if (k === 'placeOfService') vals.push(String(updates[k] || '').slice(0, 2));
      else if (k === 'schoolOrganizationId' || k === 'billingOfficeLocationId') {
        vals.push(Number(updates[k] || 0) || null);
      }
      else vals.push(updates[k]);
    }
    if (!fields.length) return this.findById(id, db);
    vals.push(id);
    await db.execute(
      `UPDATE agency_service_locations SET ${fields.join(', ')}, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
      vals
    );
    return this.findById(id, db);
  }
}

export default AgencyServiceLocation;
