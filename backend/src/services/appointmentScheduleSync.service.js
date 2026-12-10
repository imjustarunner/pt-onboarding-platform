import { resolveAppointmentPresentation } from './appointmentPresentation.service.js';
import pool from '../config/database.js';
import Appointment from '../models/Appointment.model.js';
import clinicalPool from '../config/clinicalDatabase.js';
import { ensureAppointmentClinicalLink } from './appointmentClinicalLink.service.js';
import OfficeLocation from '../models/OfficeLocation.model.js';
import { moveOfficeSessionOccurrence } from './officeSessionMove.service.js';

export async function assertAppointmentCanMove(appointment) {
  if (!appointment) return;
  if (!['scheduled', 'confirmed', 'client_confirmed', 'reschedule_requested', 'checked_in', 'completed'].includes(String(appointment.status))) {
    throw Object.assign(new Error('This appointment cannot be moved in its current status. Preserve canceled and missed appointment records.'), { status: 409 });
  }
  const {attendanceStatus}=await resolveAppointmentPresentation(appointment);
  if(['learning','tutoring'].includes(appointment.businessType)&&['ended','completed','in_progress'].includes(attendanceStatus)){
    throw Object.assign(new Error('The tutoring session has recorded attendance. Its booked time and location are read-only.'),{status:409,code:'APPOINTMENT_SCHEDULE_LOCKED'});
  }
  const [notes] = await clinicalPool.execute(
    `SELECT n.id,n.note_type FROM clinical_notes n JOIN clinical_sessions s ON s.id = n.clinical_session_id
     WHERE (s.appointment_id = ? OR s.id = ?) AND n.is_deleted = 0 AND n.provider_signed_at IS NOT NULL
     ORDER BY CASE WHEN n.note_type IN ('APPOINTMENT_CHANGE','APPOINTMENT_WAIVER') THEN 1 ELSE 0 END,n.id LIMIT 1`,
    [appointment.id, appointment.clinicalSessionId || null]
  );
  if (notes.length) {
    if (['APPOINTMENT_CHANGE','APPOINTMENT_WAIVER'].includes(notes[0].note_type)) {
      const [[reinstated]] = await pool.execute(
        `SELECT id FROM appointment_reinstatements WHERE appointment_id=? AND agency_id=? AND follow_up_state='complete'
         ORDER BY id DESC LIMIT 1`, [appointment.id,appointment.agencyId]);
      if (reinstated) return;
    }
    throw Object.assign(new Error('This appointment has a signed note. Create a new appointment to preserve the signed record.'), { status: 409 });
  }
}

export async function assertProviderEventCanMove(providerScheduleEventId, startAt, endAt) {
  const appointment = await Appointment.findByProviderScheduleEventId(providerScheduleEventId);
  if (!appointment) return;
  const instant = (v) => v instanceof Date ? v.getTime() : Date.parse(String(v).replace(' ', 'T').replace(/Z?$/, 'Z'));
  if ((startAt === undefined || instant(startAt) === instant(appointment.startAt))
    && (endAt === undefined || instant(endAt) === instant(appointment.endAt))) return;
  await assertAppointmentCanMove(appointment);
}

export async function moveOfficeFromProviderEvent(providerScheduleEventId, startAt, endAt, actorUserId) {
  const appointment = await Appointment.findByProviderScheduleEventId(providerScheduleEventId);
  if (!appointment?.officeEventId || ['TELEHEALTH','VIRTUAL'].includes(String(appointment.modality).toUpperCase()) || +new Date(endAt) <= Date.now()) return;
  const instant = (v) => v instanceof Date ? v.getTime() : Date.parse(String(v).replace(' ', 'T').replace(/Z?$/, 'Z'));
  if ((startAt === undefined || instant(startAt) === instant(appointment.startAt))
      && (endAt === undefined || instant(endAt) === instant(appointment.endAt))) return;
  const office = await OfficeLocation.findById(appointment.officeLocationId);
  await moveOfficeSessionOccurrence({ eventId: appointment.officeEventId, newRoomId: appointment.roomId,
    startAt: startAt ?? appointment.startAt, endAt: endAt ?? appointment.endAt, timeZone: office?.timezone || appointment.sourceTimezone,
    actorUserId });
}

// Calendar series edits call updateForProvider for every affected occurrence.
// Keep each appointment and its clinical service time aligned with that occurrence.
export async function syncAppointmentFromProviderEvent(event, actorUserId = null, noticeOptions) {
  const appointment = await Appointment.findByProviderScheduleEventId(event.id);
  if (!appointment) return;
  await Appointment.update(appointment.id, {
    startAt: event.start_at, endAt: event.end_at, updatedByUserId: actorUserId, acknowledgedTimeConflicts: noticeOptions?.acknowledgedTimeConflicts
  });
  await ensureAppointmentClinicalLink(appointment.id, actorUserId);
  const { scheduleSessionNotifications } = await import('./sessionNotification.service.js');
  await scheduleSessionNotifications(appointment.id, { replace: true });
  const instant = v => new Date(v instanceof Date ? v : String(v).replace(' ', 'T').replace(/Z?$/, 'Z')).getTime();
  if (instant(appointment.startAt) !== instant(event.start_at) || instant(appointment.endAt) !== instant(event.end_at)) {
    await (await import('./appointmentScheduleNotice.service.js')).appointmentScheduleNotices.queue(appointment.id, { eventType: 'moved', before: appointment, actorUserId, ...noticeOptions });
  }
}

export async function cancelAppointmentsFromCalendar(eventIds, actorUserId) {
  const { cancelAppointment } = await import('./appointment.service.js');
  for (const eventId of eventIds) {
    const appointment = await Appointment.findByProviderScheduleEventId(eventId);
    if (!appointment || !['scheduled', 'confirmed'].includes(appointment.status)) continue;
    await cancelAppointment(appointment.id, { actorUserId, actorRole: 'provider', reason: 'Provider calendar session canceled' });
  }
}
