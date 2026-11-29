import pool from '../config/database.js';
import GoogleCalendarService from './googleCalendar.service.js';
import { parseUtcDate } from '../utils/officeEventDateTime.util.js';

export const appointmentCalendarCopyId = scheduleEventId => `client${Number(scheduleEventId).toString(16)}`;
const fail = (message, status = 409) => Object.assign(new Error(message), { status });

export async function recoverAppointmentCalendarCopy(appointment, actorUserId, { db = pool, google = GoogleCalendarService } = {}) {
  const startAt = parseUtcDate(appointment.startAt);
  const endAt = parseUtcDate(appointment.endAt);
  if (!['scheduled', 'confirmed', 'client_confirmed'].includes(appointment.status) || !startAt || !endAt || +endAt <= Date.now()) {
    throw fail('Calendar recovery is available for active appointments that have yet to end.');
  }

  const [[source]] = await db.execute(`SELECT a.office_event_id, p.id AS schedule_id, p.google_event_id,
      p.event_timezone, u.email AS provider_email
    FROM appointments a
    JOIN users u ON u.id=a.provider_user_id
    LEFT JOIN provider_schedule_events p ON p.id=a.provider_schedule_event_id AND p.agency_id=a.agency_id
      AND p.provider_id=a.provider_user_id AND p.start_at=a.start_at AND p.end_at=a.end_at
      AND COALESCE(p.status,'ACTIVE') NOT IN ('CANCELLED','CANCELED','DELETED')
    WHERE a.id=? AND a.agency_id=? AND a.provider_user_id=? AND a.start_at=? AND a.end_at=?
      AND a.status IN ('scheduled','confirmed','client_confirmed')
      AND EXISTS (SELECT 1 FROM appointment_participants ap WHERE ap.appointment_id=a.id AND ap.client_id IS NOT NULL)`,
  [appointment.id, appointment.agencyId, appointment.providerUserId, startAt, endAt]);

  let result;
  if (source?.schedule_id && (source.google_event_id || !source.office_event_id)) {
    result = await google.upsertProviderPrimaryCalendarEvent({
      subjectEmail: source.provider_email, existingGoogleEventId: source.google_event_id,
      stableInsertId: appointmentCalendarCopyId(source.schedule_id), recoverMissing: true,
      summary: 'Client session', privateClientEvent: true, sendUpdates: 'none',
      startAt, endAt, timeZone: source.event_timezone || appointment.sourceTimezone,
      disableReminders: appointment.notificationMode === 'off'
    });
    if (result.ok && result.googleEventId && !result.existing) {
      const [saved] = await db.execute(`UPDATE provider_schedule_events p
        JOIN appointments a ON a.provider_schedule_event_id=p.id AND a.agency_id=p.agency_id AND a.provider_user_id=p.provider_id
        SET p.google_event_id=?, p.google_html_link=?, p.updated_by_user_id=?
        WHERE p.id=? AND a.id=? AND a.agency_id=? AND (p.google_event_id <=> ? OR p.google_event_id=?)
          AND p.start_at=a.start_at AND p.end_at=a.end_at AND a.start_at=? AND a.end_at=?
          AND a.status IN ('scheduled','confirmed','client_confirmed')`,
      [result.googleEventId, result.htmlLink || null, actorUserId, source.schedule_id, appointment.id,
        appointment.agencyId, source.google_event_id, result.googleEventId, startAt, endAt]);
      // A simultaneous recovery can have saved this same deterministic copy.
      if (!saved.affectedRows) throw fail('The calendar link changed while recovering this session. Reopen the session to check its copy.');
    }
  } else if (source?.office_event_id) {
    result = await google.upsertBookedOfficeEvent({
      officeEventId: source.office_event_id, sendUpdates: 'none', recoverForAppointment: appointment
    });
  } else {
    throw fail('This appointment has no matching app calendar entry to recover. Review its scheduling source.');
  }
  if (!result?.ok || !result.googleEventId) {
    if (result?.reason === 'google_calendar_time_mismatch') throw fail('The linked Google Calendar event uses a different time. Compare it with the saved appointment before making changes.');
    if (result?.reason === 'office_calendar_link_mismatch') throw fail('The saved office reservation differs from this appointment. Review the room booking before recovering its calendar copy.');
    if (result?.reason === 'missing_room_resource_email') throw fail('The room needs a Google Calendar resource before this booking can sync.');
    throw fail('Google Calendar could not verify or recover the copy. Check the provider’s calendar connection and try again.', 424);
  }
  if (!result.existing) {
    await db.execute('INSERT INTO user_activity_log (action_type,user_id,agency_id,metadata) VALUES (?,?,?,?)',
      ['appointment_calendar_copy_recovered', actorUserId, appointment.agencyId, JSON.stringify({ appointmentId: appointment.id })]);
  }
  return { existing: !!result.existing, url: result.htmlLink || null };
}
