import pool from '../config/database.js';

export async function findHirePortalAgency(userId, agencyId = null, { accountSetup = false, database = pool } = {}) {
  const [rows] = await database.execute(
    `SELECT a.id, a.name, a.official_name, a.logo_url, a.logo_path, a.color_palette, a.theme_settings,
            a.phone_number, a.portal_url, a.slug, a.custom_domain, a.organization_type, a.feature_flags,
            a.street_address, a.city, a.state, a.postal_code, a.is_active, a.is_archived
     FROM agencies a
     JOIN user_agencies ua ON ua.agency_id = a.id
     LEFT JOIN hire_portal_packets hp ON hp.user_id = ua.user_id
     LEFT JOIN hire_journeys j ON j.user_id = ua.user_id
     LEFT JOIN hiring_profiles p ON p.candidate_user_id = ua.user_id
     LEFT JOIN hiring_job_descriptions job ON job.id = p.job_description_id
     WHERE ua.user_id = ? AND ua.is_active=1 AND a.is_active=1 AND COALESCE(a.is_archived,0)=0
       AND (? IS NULL OR a.id = ?)
       AND a.id = COALESCE(hp.agency_id, j.agency_id, job.agency_id, a.id)
       AND (? = 0 OR j.agency_id IS NULL OR j.agency_id = a.id)
     ORDER BY a.id LIMIT 2`,
    [userId, agencyId, agencyId, Number(accountSetup)]
  );
  if (accountSetup && rows.length !== 1) {
    throw Object.assign(new Error('People Operations needs to confirm the hiring organization before setting up this work account.'), {status:409});
  }
  return rows[0] || null;
}
