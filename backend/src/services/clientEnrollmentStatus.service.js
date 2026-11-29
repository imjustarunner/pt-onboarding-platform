import pool from '../config/database.js';
import clinicalPool from '../config/clinicalDatabase.js';
import {schoolYearDateRange} from '../utils/schoolYear.js';

const held = new Set(['inactive','terminated','archived','dead','waitlist','pending_corrections',
  'not_returning','unable_to_reach','other_transfer','recommend_termination','confirmation_pending',
  'continuation_unknown','returning','spring_update_pending']);
const statusLabels = {
  received:'Received',in_process:'In Process',ready_to_schedule:'Ready to Schedule',
  needs_day_assignment:'Needs Day Assignment',scheduled:'Scheduled',current:'Current',being_seen:'Being Seen'
};
export async function ensureEnrollmentStatusCatalog(agencyId, db=pool) {
  for (const [key,label] of Object.entries(statusLabels)) {
    await db.execute(`INSERT INTO client_statuses(agency_id,status_key,label,is_active) VALUES(?,?,?,1)
      ON DUPLICATE KEY UPDATE id=id`, [agencyId,key,label]);
  }
}

const intakeStages = new Set(['','prospective','received','packet','pending','in_process','onboarded',
  'ready_to_schedule','needs_day_assignment','scheduled','current','being_seen']);

export function enrollmentStatusFromFacts(client) {
  const key = String(client.status_key || '').toLowerCase();
  if (held.has(key) || !intakeStages.has(key) || client.terminated_at
    || ['ARCHIVED','DECLINED','ON_HOLD'].includes(client.status)) return null;
  const school = Number(client.is_school) === 1;
  if (Number(client.import_complete) || Number(client.has_completed_care)
    || (!school && key === 'current') || key === 'being_seen') return school ? 'being_seen' : 'current';
  if (school && ['current','onboarded','confirmed_returning'].includes(key)) return null;
  if (Number(client.has_appointment)) return 'scheduled';
  if (Number(client.has_provider)) {
    if (!school || Number(client.intake_complete) && Number(client.has_day)) return 'ready_to_schedule';
    return Number(client.intake_complete) ? 'needs_day_assignment' : 'in_process';
  }
  return ['scheduled','ready_to_schedule','needs_day_assignment','in_process'].includes(key) ? 'received' : null;
}

// Use the current service assignments, with legacy assignments only when a
// service enrollment has not yet replaced them. Never reopen a closed chart.
export async function reconcileClientEnrollmentStatus({ clientId, agencyId, actorUserId = null }, db = pool, clinical = clinicalPool) {
  if (db === pool) {
    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      const result = await reconcileClientEnrollmentStatus({ clientId, agencyId, actorUserId }, connection, clinical);
      await connection.commit();
      return result;
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally { connection.release(); }
  }
  const [[client]] = await db.execute(`SELECT c.*,s.status_key,
    (o.organization_type='school' OR (c.client_type='school' AND COALESCE(o.organization_type,'agency') IN ('agency','clinical'))) AS is_school,
    (EXISTS(SELECT 1 FROM client_service_enrollments e JOIN users u ON u.id=e.provider_user_id AND u.is_active=1
      JOIN user_agencies ua ON ua.user_id=u.id AND ua.agency_id=e.agency_id AND ua.is_active=1
      WHERE e.client_id=c.id AND e.agency_id=c.agency_id AND e.is_active=1 AND COALESCE(e.service_status,'active')='active')
      OR (NOT EXISTS(SELECT 1 FROM client_service_enrollments e WHERE e.client_id=c.id AND e.agency_id=c.agency_id)
        AND (c.provider_id IS NOT NULL OR EXISTS(SELECT 1 FROM client_provider_assignments p
          WHERE p.client_id=c.id AND p.is_active=1 AND (p.organization_id=c.agency_id OR p.organization_id=c.organization_id))))) AS has_provider,
    (c.service_day IN ('Monday','Tuesday','Wednesday','Thursday','Friday')
      OR EXISTS(SELECT 1 FROM client_provider_assignments day_assignment WHERE day_assignment.client_id=c.id
        AND day_assignment.organization_id=c.organization_id AND day_assignment.is_active=1
        AND day_assignment.service_day IN ('Monday','Tuesday','Wednesday','Thursday','Friday'))) AS has_day,
    (c.staff_onboarding_completed_at IS NOT NULL OR JSON_EXTRACT(c.agency_intake_json,'$.agencyIntakeComplete')=TRUE) AS intake_complete,
    (JSON_UNQUOTE(JSON_EXTRACT(c.onboarding_docs_json,'$.recordsImport.status'))='complete') AS import_complete,
    EXISTS(SELECT 1 FROM appointments done JOIN appointment_participants p ON p.appointment_id=done.id
      WHERE p.client_id=c.id AND p.role IN ('client','student') AND done.agency_id=c.agency_id
        AND LOWER(done.status)='completed' AND done.end_at<=UTC_TIMESTAMP()) AS has_completed_appointment,
    (EXISTS(SELECT 1 FROM appointments a JOIN appointment_participants p ON p.appointment_id=a.id
      WHERE p.client_id=c.id AND p.role IN ('client','student') AND a.agency_id=c.agency_id
        AND LOWER(a.status) IN ('scheduled','confirmed','in_progress') AND a.end_at>UTC_TIMESTAMP())
      OR EXISTS(SELECT 1 FROM office_events e WHERE e.client_id=c.id AND e.status='BOOKED' AND e.end_at>UTC_TIMESTAMP()
        AND (CAST(JSON_UNQUOTE(JSON_EXTRACT(e.session_context_json,'$.agencyId')) AS UNSIGNED)=c.agency_id
          OR (JSON_EXTRACT(e.session_context_json,'$.agencyId') IS NULL AND e.office_location_id IN (SELECT id FROM office_locations WHERE agency_id=c.agency_id))))) AS has_appointment
    FROM clients c LEFT JOIN client_statuses s ON s.id=c.client_status_id LEFT JOIN agencies o ON o.id=c.organization_id
    WHERE c.id=? AND c.agency_id=? FOR UPDATE`, [clientId, agencyId]);
  if (!client || held.has(client.status_key) || client.terminated_at || ['ARCHIVED','DECLINED','ON_HOLD'].includes(client.status)) return { changed: false };
  const [[care]] = await clinical.execute(`SELECT COUNT(*)>0 AS has_completed_care, DATE(MIN(s.scheduled_start_at)) AS service_date FROM clinical_sessions s
    WHERE s.client_id=? AND s.agency_id=? AND s.scheduled_start_at<=UTC_TIMESTAMP() AND s.scheduled_start_at>=?
      AND COALESCE(s.encounter_status,'') NOT IN ('cancelled','canceled','voided','no_show')
      AND (s.appointment_id IS NOT NULL OR s.office_event_id IS NOT NULL)
      AND (s.encounter_status='completed' OR EXISTS(SELECT 1 FROM clinical_notes n
        WHERE n.clinical_session_id=s.id AND n.client_id=s.client_id AND n.agency_id=s.agency_id
          AND n.provider_signed_at IS NOT NULL AND n.is_deleted=0 AND UPPER(COALESCE(n.note_type,''))<>'TERMINATION'))
      `, [clientId, agencyId, Number(client.is_school)?schoolYearDateRange().startYmd:'1000-01-01']);
  const { servicesConfirmedThisSchoolYear } = await import('../utils/fallReadiness.js');
  const careEvidence = {has_completed_care: Number(care?.has_completed_care) || (Number(client.is_school) && servicesConfirmedThisSchoolYear(client))};
  const key = enrollmentStatusFromFacts({ ...client, ...careEvidence, has_completed_care: Number(careEvidence?.has_completed_care) || (!Number(client.is_school) && Number(client.has_completed_appointment)) });
  if (!key || key === client.status_key) return { changed: false, statusKey: key || client.status_key };
  await db.execute(`INSERT INTO client_statuses(agency_id,status_key,label,is_active) VALUES(?,?,?,1)
    ON DUPLICATE KEY UPDATE id=id`, [agencyId,key,statusLabels[key]]);
  const [[target]] = await db.execute('SELECT id FROM client_statuses WHERE agency_id=? AND status_key=? AND is_active=1 LIMIT 1', [agencyId, key]);
  if (!target) return { changed: false, skipped: 'missing_catalog', statusKey: key };
  const workflow = ['received','in_process'].includes(key) ? 'PACKET' : 'ACTIVE';
  const serviceDate = Number(client.is_school) && Number(care?.has_completed_care) && !servicesConfirmedThisSchoolYear(client)
    ? care.service_date : null;
  await db.execute(`UPDATE clients SET client_status_id=?,status=?,updated_by_user_id=?,last_activity_at=UTC_TIMESTAMP(),
    services_started_at=COALESCE(?,services_started_at) WHERE id=? AND agency_id=?`,
    [target.id, workflow, actorUserId, serviceDate, clientId, agencyId]);
  await db.execute(`INSERT INTO client_status_history(client_id,changed_by_user_id,field_changed,from_value,to_value,note)
    VALUES(?,?,'client_status_id',?,?,?)`, [clientId, actorUserId, String(client.client_status_id || ''), String(target.id),
    'Enrollment status updated from current assignments, appointments, imported records and completed care.']);
  return { changed: true, statusKey: key };
}

export async function reconcileAppointmentEnrollmentStatuses(appointmentId, {db=pool,actorUserId=null}={}) {
  const [clients] = await db.execute(`SELECT DISTINCT a.agency_id,p.client_id FROM appointments a
    JOIN appointment_participants p ON p.appointment_id=a.id
    WHERE a.id=? AND p.role IN ('client','student') AND p.client_id IS NOT NULL`, [appointmentId]);
  for (const client of clients) await reconcileClientEnrollmentStatus({
    clientId:client.client_id,agencyId:client.agency_id,actorUserId
  }, db);
}
