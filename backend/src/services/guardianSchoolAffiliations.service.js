import pool from '../config/database.js';
import ClientSchoolStaffRoiAccess from '../models/ClientSchoolStaffRoiAccess.model.js';
import { sqlUnicodeEq } from '../utils/mysqlCollation.js';
import { guardianServiceAllowed } from '../utils/guardianServiceRestrictions.js';
import {loadGuardianRoiConsentForClients} from './schoolRoiGuardianConsent.service.js';
import { guardianCanReadIntakeDocuments } from '../utils/guardianDocumentAccess.js';
import {publicUploadsUrlFromStoredPath} from '../utils/uploads.js';
import { portalProfilePath } from './familyIntroduction.logic.js';

// Display context only: an affiliation never grants school staff or guardian access.
// Call with the already-authorized, guardian-safe overview rows, never request IDs.
export async function attachGuardianSchoolAffiliations(clients = [], { guardianUserId, providerClientIds = [], documentClientIds = [], loadConsent = loadGuardianRoiConsentForClients,
  loadStaffRoster = args => ClientSchoolStaffRoiAccess.listSchoolStaffRosterForClient(args) } = {}) {
  const visible = clients.filter(c => !c.no_view && !c.permissions_json?.relationshipRevoked && !c.permissions_json?.billingOnly
    && guardianServiceAllowed(c, { agency_id:c.agency_id, service_kind:'counseling' }) && (!c.guardian_portal_locked || c.relationship_type === 'self'));
  const ids = visible.map(c => Number(c.client_id)).filter(id => id > 0);
  if (!ids.length) return clients.map(c => ({ ...c, school_affiliations: [] }));
  const [rows] = await pool.execute(
    `SELECT coa.client_id, coa.organization_id, a.name, a.logo_url,a.logo_path,
            (coa.is_active=1 AND a.is_active=1 AND COALESCE(a.is_archived,0)=0) AS is_active, coa.is_primary
     FROM client_organization_assignments coa
     JOIN clients c ON c.id=coa.client_id
     JOIN agencies a ON a.id = coa.organization_id AND a.organization_type = 'school'
     WHERE coa.client_id IN (${ids.map(() => '?').join(',')})
       AND (c.organization_id=a.id OR EXISTS (SELECT 1 FROM organization_affiliations oa WHERE oa.agency_id=c.agency_id AND oa.organization_id=a.id)
         OR EXISTS (SELECT 1 FROM agency_schools sc WHERE sc.agency_id=c.agency_id AND sc.school_organization_id=a.id))
     ORDER BY coa.is_active DESC, coa.is_primary DESC, a.name`, ids
  );
  const byClient = new Map(ids.map(id => [id, []]));
  for (const row of rows) {
    byClient.get(Number(row.client_id))?.push({
      organization_id: Number(row.organization_id), name: row.name,
      logo_url: row.logo_url || (row.logo_path ? `/api/${row.logo_path.replace(/^\/+/, '')}` : null),
      status: Number(row.is_active) === 1 ? 'current' : 'former',
      is_primary: Number(row.is_primary) === 1
    });
  }
  const result = clients.map(client => {
    const schools = byClient.get(Number(client.client_id));
    // Legacy primary schools remain visible; an explicit inactive record wins.
    if (schools && client.organization_type === 'school' && !schools.some(s => s.organization_id === Number(client.organization_id))) {
      schools.unshift({ organization_id: Number(client.organization_id), name: client.organization_name,
        logo_url: client.organization_logo_url || null, status: Number(client.organization_active ?? 1) ? 'current' : 'former', is_primary: true });
    }
    return { ...client, school_affiliations: schools || [] };
  });
  const schoolClients = result.filter(c => c.school_affiliations.length);
  if (!schoolClients.length) return result;
  const schoolIds = schoolClients.map(c => Number(c.client_id));
  const placeholders = schoolIds.map(() => '?').join(',');
  const providerSql = `SELECT p.client_id, p.organization_id, p.service_day, p.is_active, p.provider_user_id,
                         TRIM(CONCAT(COALESCE(u.first_name,''), ' ', COALESCE(u.last_name,''))) AS name,
                         (SELECT DATE_FORMAT(s.start_time, '%h:%i %p') FROM soft_schedule_slots s
                           WHERE s.client_id=p.client_id AND s.provider_user_id=p.provider_user_id
                             AND s.school_organization_id=p.organization_id AND s.start_time IS NOT NULL
                           ORDER BY (${sqlUnicodeEq('LOWER(CAST(s.weekday AS CHAR CHARACTER SET utf8mb4))', "LOWER(COALESCE(p.service_day,''))")}) DESC, s.slot_index LIMIT 1) AS soft_time,
                         ag.slug AS agency_slug
                  FROM client_provider_assignments p
                  JOIN users u ON u.id=p.provider_user_id
                  JOIN clients cl ON cl.id=p.client_id
                  JOIN agencies ag ON ag.id=cl.agency_id
                  WHERE p.client_id IN (${placeholders})
                  UNION ALL
                  SELECT c.id, c.organization_id, c.service_day, 1, c.provider_id,
                         TRIM(CONCAT(COALESCE(u.first_name,''), ' ', COALESCE(u.last_name,''))),
                         (SELECT DATE_FORMAT(s.start_time, '%h:%i %p') FROM soft_schedule_slots s
                           WHERE s.client_id=c.id AND s.provider_user_id=c.provider_id
                             AND s.school_organization_id=c.organization_id AND s.start_time IS NOT NULL
                           ORDER BY (${sqlUnicodeEq('LOWER(CAST(s.weekday AS CHAR CHARACTER SET utf8mb4))', "LOWER(COALESCE(c.service_day,''))")}) DESC, s.slot_index LIMIT 1),
                         ag.slug
                  FROM clients c JOIN users u ON u.id=c.provider_id
                  JOIN agencies ag ON ag.id=c.agency_id
                  WHERE c.id IN (${placeholders}) AND NOT EXISTS
                    (SELECT 1 FROM client_provider_assignments p WHERE p.client_id=c.id AND p.organization_id=c.organization_id)`;
  const legacyProviderSql = `SELECT p.client_id, p.organization_id, p.service_day, p.is_active,
                         TRIM(CONCAT(COALESCE(u.first_name,''), ' ', COALESCE(u.last_name,''))) AS name
                  FROM client_provider_assignments p JOIN users u ON u.id=p.provider_user_id
                  WHERE p.client_id IN (${placeholders})
                  UNION ALL
                  SELECT c.id, c.organization_id, c.service_day, 1,
                         TRIM(CONCAT(COALESCE(u.first_name,''), ' ', COALESCE(u.last_name,'')))
                  FROM clients c JOIN users u ON u.id=c.provider_id
                  WHERE c.id IN (${placeholders}) AND NOT EXISTS
                    (SELECT 1 FROM client_provider_assignments p WHERE p.client_id=c.id AND p.organization_id=c.organization_id)`;
  let providers;
  try {
    [providers] = await pool.execute(providerSql, [...schoolIds, ...schoolIds]);
  } catch (error) {
    if (error?.code !== 'ER_BAD_FIELD_ERROR' && error?.code !== 'ER_NO_SUCH_TABLE') throw error;
    [providers] = await pool.execute(legacyProviderSql, [...schoolIds, ...schoolIds]);
  }
  const [[staff], [rois]] = await Promise.all([
    pool.execute(`SELECT r.client_id, r.school_organization_id, c.roi_expires_at, r.is_active,
                         TRIM(CONCAT(COALESCE(u.first_name,''), ' ', COALESCE(u.last_name,''))) AS name
                  FROM client_school_staff_roi_access r JOIN clients c ON c.id=r.client_id JOIN users u ON u.id=r.school_staff_user_id
                  WHERE r.client_id IN (${placeholders}) ORDER BY u.last_name,u.first_name`, schoolIds),
    pool.execute(`SELECT r.client_id,r.school_organization_id,r.status,r.signed_at,
                         CASE WHEN c.organization_id=r.school_organization_id THEN c.roi_expires_at ELSE NULL END AS expires_at,
                         (SELECT MIN(d.id) FROM intake_submission_documents d
                          JOIN intake_submissions s ON s.id=d.intake_submission_id
                          WHERE s.id=r.latest_intake_submission_id AND s.guardian_user_id=?
                            AND d.client_id=r.client_id AND d.signed_pdf_path IS NOT NULL
                            AND JSON_EXTRACT(d.audit_trail,'$.smartSchoolRoi')=true) AS document_id
                  FROM client_school_roi_signing_links r JOIN clients c ON c.id=r.client_id
                  WHERE r.client_id IN (${placeholders}) AND (r.recipient_guardian_user_id = ?
                    OR (r.recipient_guardian_user_id = 0 AND EXISTS(SELECT 1 FROM intake_submissions own_submission
                      WHERE own_submission.id = r.latest_intake_submission_id AND own_submission.guardian_user_id = ?)))
                  ORDER BY (r.recipient_guardian_user_id > 0) DESC, r.id DESC`, [Number(guardianUserId) || 0, ...schoolIds, Number(guardianUserId) || 0, Number(guardianUserId) || 0])
  ]);
  // A release signed in enrollment need not have a later standalone signing link.
  // Read the same signed evidence used by Tasks; never issue or change a release.
  const canReadSchoolDocuments = client => documentClientIds.includes(Number(client.client_id))
    && guardianCanReadIntakeDocuments({access_enabled:1,permissions_json:client.permissions_json});
  const readable = schoolClients.filter(canReadSchoolDocuments);
  // A scheduled school visit is also assignment evidence. Some migrated charts
  // have no legacy provider/day row, although the family can see the actual visit.
  const [scheduledProviders]=await pool.execute(`SELECT DISTINCT ap.client_id,l.school_organization_id AS organization_id,
    a.provider_user_id,1 AS is_active,CONCAT_WS(' ',u.first_name,u.last_name) AS name,ag.slug AS agency_slug
    FROM appointments a JOIN appointment_participants ap ON ap.appointment_id=a.id
    JOIN clients c ON c.id=ap.client_id AND c.agency_id=a.agency_id
    JOIN agency_service_locations l ON l.id=a.service_location_id AND l.agency_id=a.agency_id AND l.school_organization_id IS NOT NULL
    JOIN users u ON u.id=a.provider_user_id AND u.is_active=1 AND COALESCE(u.is_archived,0)=0
    JOIN user_agencies ua ON ua.user_id=u.id AND ua.agency_id=a.agency_id AND ua.is_active=1
    JOIN agencies ag ON ag.id=a.agency_id
    WHERE ap.client_id IN (${placeholders}) AND a.status IN ('scheduled','confirmed','client_confirmed','in_progress') AND a.end_at>UTC_TIMESTAMP()`,schoolIds);
  for(const provider of scheduledProviders)if(!providers.some(p=>Number(p.client_id)===Number(provider.client_id)&&Number(p.organization_id)===Number(provider.organization_id)&&Number(p.provider_user_id)===Number(provider.provider_user_id)))providers.push(provider);
  const visibleProviderIds=[...new Set(providers.filter(p=>providerClientIds.includes(Number(p.client_id))).map(p=>Number(p.provider_user_id)).filter(id=>id>0))];
  // Only the same published presentation fields used by the public directory.
  // Clinical notes, private staff fields and contact details are never returned.
  const [publicProfiles]=visibleProviderIds.length?await pool.execute(`SELECT u.id,u.credential,u.title,u.profile_photo_path,
    COALESCE(NULLIF(p.public_blurb,''),u.provider_school_info_blurb) AS public_blurb
    FROM users u LEFT JOIN provider_public_profiles p ON p.user_id=u.id
    WHERE u.id IN (${visibleProviderIds.map(()=>'?').join(',')})`,visibleProviderIds):[[]];
  const publicProfileById=new Map(publicProfiles.map(p=>[Number(p.id),p]));
  const consentBySchool = new Map();
  for (const schoolId of new Set(readable.flatMap(client => client.school_affiliations.map(school => school.organization_id)))) {
    const clientIds = readable.filter(client => client.school_affiliations.some(school => school.organization_id === schoolId))
      .map(client => Number(client.client_id));
    consentBySchool.set(schoolId, await loadConsent({clientIds,schoolOrganizationId:schoolId,db:pool}));
  }
  for (const client of schoolClients) for (const school of client.school_affiliations) {
    const sameSchool = row => Number(row.client_id) === Number(client.client_id) && Number(row.organization_id || row.school_organization_id) === school.organization_id;
    school.providers = providerClientIds.includes(Number(client.client_id)) ? providers.filter(sameSchool).map(p => ({
      id:Number(p.provider_user_id)||null,
      name: p.name || 'Assigned provider',
      credential:publicProfileById.get(Number(p.provider_user_id))?.credential||null,
      title:publicProfileById.get(Number(p.provider_user_id))?.title||null,
      photo_url:publicUploadsUrlFromStoredPath(publicProfileById.get(Number(p.provider_user_id))?.profile_photo_path||null),
      bio:String(publicProfileById.get(Number(p.provider_user_id))?.public_blurb||'').trim(),
      service_day: p.service_day || null,
      soft_time: p.soft_time || null,
      profile_url: portalProfilePath({ agencySlug: p.agency_slug, providerId: p.provider_user_id, providerName: p.name }),
      status: school.status === 'current' && Number(p.is_active) === 1 ? 'current' : 'former'
    })) : [];
    const canRead = canReadSchoolDocuments(client);
    school.staff_visible = canRead;
    school.staff = [];
    if (!canRead) { school.roi = null; continue; }
    const consent = consentBySchool.get(school.organization_id)?.get(Number(client.client_id)) || [];
    const records = staff.filter(sameSchool);
    if (school.status === 'current') {
      const roster = await loadStaffRoster({ clientId:Number(client.client_id), schoolOrganizationId:school.organization_id,
        roiExpiresAt:records[0]?.roi_expires_at || null, guardianConsent:consent });
      school.staff = roster.map(person => ({
        name:[person.first_name, person.last_name].filter(Boolean).join(' ') || 'School staff member',
        role_title:person.role_title || null, access_state:person.effective_access_state, status:'current'
      }));
    } else {
      school.staff = records.map(person => ({name:person.name || 'School staff member', status:'former'}));
    }
    const roi = rois.find(sameSchool);
    school.roi = roi ? { status: roi.status, signed_at: roi.signed_at || null, expires_at: roi.expires_at || null,
      document_id:Number(roi.document_id) || null } : {status:'not_on_file'};
    if(!roi) {
      const own=consent
        .flatMap(item=>item.decisions||[]).filter(decision=>Number(decision.guardianUserId)===Number(guardianUserId));
      if(own.length){
        const latest=[...own].sort((a,b)=>new Date(b.signedAt)-new Date(a.signedAt))[0];
        school.roi={status:own.some(decision=>!decision.expired)?'completed':'expired',signed_at:latest.signedAt,expires_at:null,document_id:null,source:'signed_enrollment'};
      }
    }
  }
  return result;
}
