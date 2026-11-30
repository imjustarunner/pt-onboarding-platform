import pool from '../config/database.js';
import { clientServiceKindsForAgency } from './clientServiceCatalog.service.js';
import { recentCoachingInquiries } from './coachingInquiry.service.js';

const json = value => typeof value === 'string' ? JSON.parse(value) : value;

// Configuration readiness only. A configured sender or working-hours row is
// never represented as a verified delivery or a currently bookable opening.
export async function coachingPracticeSetup(agencyId, db = pool) {
  const [[agency]] = await db.execute(`SELECT id,name,slug,organization_type,account_owner_user_id
    FROM agencies WHERE id=? AND is_active=1 AND COALESCE(is_archived,0)=0`, [agencyId]);
  if (!agency || agency.organization_type !== 'life_coach') throw Object.assign(new Error('Choose an active coaching agency.'), {status:404});
  const [serviceKinds, [links], [documents], [senders], [hours], inquiries] = await Promise.all([
    clientServiceKindsForAgency(agencyId, db),
    db.execute(`SELECT public_key,form_type,create_client,is_active,allowed_document_template_ids,custom_messages
      FROM intake_links WHERE organization_id=? AND scope_type='agency'`, [agencyId]),
    db.execute('SELECT id FROM document_templates WHERE agency_id=? AND is_active=1', [agencyId]),
    db.execute(`SELECT i.from_email FROM agency_email_settings s JOIN email_sender_identities i
      ON i.id=s.default_sender_identity_id AND i.agency_id=s.agency_id AND i.is_active=1
      WHERE s.agency_id=?`, [agencyId]),
    db.execute(`SELECT COUNT(*) AS count FROM provider_virtual_working_hours
      WHERE agency_id=? AND provider_id=? AND available_for_intake=1
        AND (end_date IS NULL OR end_date>=CURRENT_DATE())
        AND service_type='coaching'`, [agencyId, agency.account_owner_user_id]),
    recentCoachingInquiries(agencyId, db)
  ]);
  const ids = new Set(documents.map(d => Number(d.id)));
  const coaching = links.filter(link => Number(link.is_active) === 1 && json(link.custom_messages || {})?.serviceScope === 'coaching');
  const inquiry = coaching.find(link => link.form_type === 'public_form' && !Number(link.create_client));
  const enrollment = coaching.find(link => Number(link.create_client) === 1 && link.form_type === 'intake');
  const agreementIds = json(enrollment?.allowed_document_template_ids || []);
  return {
    agency: {id:agency.id, name:agency.name, slug:agency.slug},
    serviceCategories: serviceKinds.map(kind => ({counseling:'clinical',tutoring:'learning'}[kind] || kind)),
    inquiry: {configured:!!inquiry, path:inquiry ? `/intake/${encodeURIComponent(inquiry.public_key)}` : null},
    enrollment: {configured:!!enrollment && agreementIds.length > 0 && agreementIds.every(id => ids.has(Number(id))),
      agreementCount:agreementIds.filter(id => ids.has(Number(id))).length,
      path:enrollment ? `/intake/${encodeURIComponent(enrollment.public_key)}` : null},
    sender: {configured:senders.length === 1, address:senders.length === 1 ? senders[0].from_email : null, deliveryVerified:false},
    availability: {configured:Number(hours[0]?.count || 0) > 0, liveOpeningsVerified:false},
    testInbox:'testing@itsco.health', inquiries
  };
}
