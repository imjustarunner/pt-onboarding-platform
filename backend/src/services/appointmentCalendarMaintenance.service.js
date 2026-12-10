import pool from '../config/database.js';
import OfficeEvent from '../models/OfficeEvent.model.js';
import OfficeLocation from '../models/OfficeLocation.model.js';
import OfficeBookingPlan from '../models/OfficeBookingPlan.model.js';
import { utcDateToZonedYmd } from '../utils/zonedWallTime.util.js';
import { moveOfficeSessionOccurrence } from './officeSessionMove.service.js';
import { ensureAppointmentClinicalLink } from './appointmentClinicalLink.service.js';
import { scheduleSessionNotifications } from './sessionNotification.service.js';

const asDate = (v) => v instanceof Date ? v : new Date(String(v).replace(' ', 'T').replace(/Z?$/, 'Z'));

export async function moveAppointmentOffice(appointment, startAt, endAt, actorUserId) {
  if (!appointment.officeEventId) return;
  const office = await OfficeLocation.findById(appointment.officeLocationId);
  await moveOfficeSessionOccurrence({ eventId: appointment.officeEventId, newRoomId: appointment.roomId, startAt, endAt,
    timeZone: office?.timezone || appointment.sourceTimezone, actorUserId });
}

export async function refreshAppointmentCalendar(appointment, actorUserId, { detachFromSeries = false } = {}) {
  if (appointment.providerScheduleEventId) await pool.execute(`UPDATE provider_schedule_events SET start_at = ?, end_at = ?, updated_by_user_id = ?
    ${detachFromSeries ? ', recurrence_series_id=NULL, recurrence_frequency=NULL, recurrence_policy=NULL, recurrence_index=NULL' : ''}
    WHERE id = ? AND provider_id = ? AND agency_id = ?`,
    [appointment.startAt, appointment.endAt, actorUserId, appointment.providerScheduleEventId, appointment.providerUserId, appointment.agencyId]);
  await ensureAppointmentClinicalLink(appointment.id, actorUserId);
  await scheduleSessionNotifications(appointment.id, { replace: true });
}

export async function releaseAppointmentCalendar(appointment, actorUserId,{preserveProviderReservation=false,officeDisposition=null,cancellationRevision=null}={}) {
  // Use SQL for the calendar facet to avoid calling its appointment-cancellation hook recursively.
  if (appointment.providerScheduleEventId) await pool.execute(`UPDATE provider_schedule_events SET status='CANCELLED',
    recurrence_calendar_pending=IF(google_event_id IS NULL,recurrence_calendar_pending,1),updated_by_user_id=?
    WHERE id=? AND provider_id=? AND agency_id=?`, [actorUserId, appointment.providerScheduleEventId, appointment.providerUserId, appointment.agencyId]);
  if (officeDisposition) return (await import('./appointmentOfficeDisposition.service.js')).appointmentOfficeDisposition.apply(appointment,actorUserId,officeDisposition,cancellationRevision);
  if (!appointment.officeEventId) return;
  const event = await OfficeEvent.findById(appointment.officeEventId);
  if (!event) return;
  if (event.booking_plan_id) {
    const [[plan]]=preserveProviderReservation?await pool.execute('SELECT session_context_json FROM office_booking_plans WHERE id=?',[event.booking_plan_id]):[[]];
    const context=typeof plan?.session_context_json==='string'?JSON.parse(plan.session_context_json):plan?.session_context_json;
    if(!preserveProviderReservation||Number(context?.clientId)===Number(event.client_id)){
      const office = await OfficeLocation.findById(event.office_location_id);
      await OfficeBookingPlan.addSkippedDate(event.booking_plan_id, utcDateToZonedYmd(asDate(event.start_at), office?.timezone || appointment.sourceTimezone || 'America/Denver'));
    }
  }
  await OfficeEvent.cancelOccurrence({ eventId: event.id, removeAppointmentGoogleCopy: true });
}
