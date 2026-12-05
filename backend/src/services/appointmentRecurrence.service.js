import { officeAppointmentSeriesKey } from '../utils/officeAppointmentSeries.js';
import pool from '../config/database.js';
import { RECURRING_FREQUENCIES } from '../utils/scheduleRecurrence.js';

function readContext(value) {
  if (typeof value !== 'string') return value || {};
  try { return JSON.parse(value) || {}; } catch { return {}; }
}

function clientOfficePlan(row) {
  const plan = readContext(row.booking_plan_context);
  return Number(row.booking_plan_id) > 0 && Number(row.client_id) > 0 && Number(row.agency_id) > 0
    && Number(plan.clientId) === Number(row.client_id) && Number(plan.agencyId) === Number(row.agency_id);
}

// A client's cadence belongs to the session, never to the standing room reservation.
export function appointmentRecurrence(row = {}) {
  const context = readContext(row.session_context_json);
  if (context.appointmentMoveDetached) return { recurrenceSeriesId: null, recurrenceFrequency: 'ONCE' };
  const planMatches = clientOfficePlan(row);
  const series = row.recurrence_series_id
    || officeAppointmentSeriesKey(context)
    || (context.reservedSessionBookingKey ? `office-session:${String(context.reservedSessionBookingKey).slice(0, 32)}` : null)
    || (planMatches ? `office-plan:${row.booking_plan_id}` : null);
  // A one-time room attachment cannot erase the independently saved client series.
  const recorded = String(row.recurrence_frequency || (!row.recurrence_series_id && context.reservedSessionBookingFrequency) || '').toUpperCase();
  if (recorded === 'ONCE') return { recurrenceSeriesId: null, recurrenceFrequency: 'ONCE' };
  const planFrequency = planMatches ? String(row.booking_plan_frequency || '').toUpperCase() : '';
  const requestFrequency = String(row.office_request_frequency || '').toUpperCase();
  const siblingFrequency = String(row.series_frequency || '').toUpperCase();
  const frequency = [recorded, siblingFrequency, requestFrequency, planFrequency].find(value => RECURRING_FREQUENCIES.includes(value));
  return { recurrenceSeriesId: series, recurrenceFrequency: frequency || (series ? null : 'ONCE') };
}

export async function getAppointmentRecurrence(appointment, db = pool) {
  if (!appointment.providerScheduleEventId && !appointment.officeEventId) return appointmentRecurrence();
  const [[row]] = await db.execute(`SELECT p.recurrence_series_id, p.recurrence_frequency, e.session_context_json,
      plan.id AS booking_plan_id, plan.booked_frequency AS booking_plan_frequency, plan.session_context_json AS booking_plan_context,
      e.client_id, a.agency_id,
      (SELECT request.recurrence FROM office_booking_requests request
        WHERE request.id=JSON_EXTRACT(e.session_context_json,'$.preciseOfficeRequestId')
          AND request.requested_provider_id=a.provider_user_id AND request.client_id=e.client_id) AS office_request_frequency,
      (SELECT IF(COUNT(DISTINCT sibling.recurrence_frequency)=1, MIN(sibling.recurrence_frequency), NULL)
        FROM provider_schedule_events sibling
        WHERE sibling.recurrence_series_id=p.recurrence_series_id AND sibling.provider_id=p.provider_id
          AND sibling.agency_id=p.agency_id AND sibling.client_id=p.client_id AND sibling.id<>p.id
          AND NULLIF(sibling.recurrence_frequency,'') IS NOT NULL) AS series_frequency
    FROM appointments a
    LEFT JOIN provider_schedule_events p ON p.id=a.provider_schedule_event_id AND p.agency_id=a.agency_id
      AND p.provider_id=a.provider_user_id
    LEFT JOIN office_events e ON e.id=a.office_event_id AND COALESCE(e.booked_provider_id,e.assigned_provider_id)=a.provider_user_id
      AND EXISTS (SELECT 1 FROM appointment_participants ap WHERE ap.appointment_id=a.id AND ap.client_id=e.client_id)
    LEFT JOIN office_booking_plans plan ON plan.id=e.booking_plan_id AND plan.standing_assignment_id=e.standing_assignment_id
    WHERE a.id=? AND a.agency_id=?`, [appointment.id, appointment.agencyId]);
  return appointmentRecurrence(row);
}

const badCadence = (message, status = 409) => Object.assign(new Error(message), { status });

/** Record a confirmed cadence for already-booked occurrences of one client series. */
export async function recordAppointmentCadence(appointment, frequency, actorUserId, db = pool) {
  if (!RECURRING_FREQUENCIES.includes(frequency)) throw badCadence('Select a valid repeat frequency.', 400);
  if (!appointment.providerScheduleEventId && !appointment.officeEventId) throw badCadence('This appointment has no linked client schedule series.');
  const connection = await db.getConnection();
  try {
    await connection.beginTransaction();
    const [[anchor]] = appointment.providerScheduleEventId ? await connection.execute(`SELECT p.id, p.client_id, p.recurrence_series_id
      FROM provider_schedule_events p JOIN appointments a ON a.provider_schedule_event_id=p.id
        AND a.agency_id=p.agency_id AND a.provider_user_id=p.provider_id
      WHERE a.id=? AND a.agency_id=? AND p.id=? AND p.recurrence_series_id IS NOT NULL
        AND EXISTS (SELECT 1 FROM appointment_participants ap WHERE ap.appointment_id=a.id AND ap.client_id=p.client_id)`,
    [appointment.id, appointment.agencyId, appointment.providerScheduleEventId]) : [[]];
    if (!anchor?.recurrence_series_id && appointment.officeEventId) {
      const result = await recordOfficeCadence(connection, appointment, frequency, actorUserId);
      await connection.commit();
      return result;
    }
    if (!anchor?.recurrence_series_id) throw badCadence('The appointment needs an existing, linked client series before recording cadence.');
    const scope = [appointment.agencyId, appointment.providerUserId, anchor.client_id, anchor.recurrence_series_id];
    const [members] = await connection.execute(`SELECT id, recurrence_frequency FROM provider_schedule_events
      WHERE agency_id=? AND provider_id=? AND client_id=? AND recurrence_series_id=? ORDER BY id FOR UPDATE`, scope);
    if (!members.some(row => Number(row.id) === Number(anchor.id))
      || members.some(row => row.recurrence_frequency && row.recurrence_frequency !== frequency)) {
      throw badCadence('This series changed or has a different saved frequency. Review its existing appointments first.');
    }
    const [updated] = await connection.execute(`UPDATE provider_schedule_events SET recurrence_frequency=?, updated_by_user_id=?
      WHERE agency_id=? AND provider_id=? AND client_id=? AND recurrence_series_id=?
        AND NULLIF(recurrence_frequency,'') IS NULL`, [frequency, actorUserId, ...scope]);
    if (updated.affectedRows) {
      await connection.execute('INSERT INTO user_activity_log (action_type,user_id,agency_id,metadata) VALUES (?,?,?,?)',
        ['appointment_series_cadence_recorded', actorUserId, appointment.agencyId,
          JSON.stringify({ appointmentId: appointment.id, frequency, occurrences: updated.affectedRows })]);
    }
    await connection.commit();
    return { recurrenceSeriesId: anchor.recurrence_series_id, recurrenceFrequency: frequency };
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

async function recordOfficeCadence(db, appointment, frequency, actorUserId) {
  const select = `SELECT e.id, e.client_id, e.session_context_json, a.agency_id,
      plan.id AS booking_plan_id, plan.booked_frequency AS booking_plan_frequency,
      plan.session_context_json AS booking_plan_context
    FROM office_events e JOIN appointments a ON a.office_event_id=e.id AND a.provider_user_id=COALESCE(e.booked_provider_id,e.assigned_provider_id)
    LEFT JOIN office_booking_plans plan ON plan.id=e.booking_plan_id AND plan.standing_assignment_id=e.standing_assignment_id
    WHERE a.agency_id=? AND a.provider_user_id=?
      AND EXISTS (SELECT 1 FROM appointment_participants ap WHERE ap.appointment_id=a.id AND ap.client_id=e.client_id)`;
  const scope = [appointment.agencyId, appointment.providerUserId];
  const [[anchor]] = await db.execute(select + ' AND a.id=? AND e.id=?', [...scope, appointment.id, appointment.officeEventId]);
  const series = appointmentRecurrence(anchor).recurrenceSeriesId;
  if (!series) throw badCadence('The appointment has no linked client series.');
  const key = readContext(anchor.session_context_json).reservedSessionBookingKey;
  const match = key ? "BINARY JSON_UNQUOTE(JSON_EXTRACT(e.session_context_json,'$.reservedSessionBookingKey')) = BINARY ?" : 'e.booking_plan_id=?';
  const [rows] = await db.execute(select + ' AND e.client_id=? AND ' + match + ' ORDER BY e.id FOR UPDATE', [...scope, anchor.client_id, key || anchor.booking_plan_id]);
  const members = rows.filter(row => appointmentRecurrence(row).recurrenceSeriesId === series);
  if (!members.some(row => row.id === anchor.id) || members.some(row => {
    const current = appointmentRecurrence(row).recurrenceFrequency;
    return current && current !== frequency;
  })) throw badCadence('The client series changed. Refresh the appointment and review the saved frequency.');
  const ids = [...new Set(members.filter(row => readContext(row.session_context_json).reservedSessionBookingFrequency !== frequency).map(row => row.id))];
  if (ids.length) {
    await db.execute(`UPDATE office_events SET session_context_json=JSON_SET(COALESCE(session_context_json,JSON_OBJECT()), '$.reservedSessionBookingFrequency', ?) WHERE id IN (${ids.map(() => '?').join(',')})`, [frequency, ...ids]);
    await db.execute('INSERT INTO user_activity_log (action_type,user_id,agency_id,metadata) VALUES (?,?,?,?)',
      ['appointment_series_cadence_recorded', actorUserId, appointment.agencyId, JSON.stringify({appointmentId:appointment.id, frequency, occurrences:ids.length})]);
  }
  return {recurrenceSeriesId:series, recurrenceFrequency:frequency};
}
