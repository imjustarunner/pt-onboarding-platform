import pool from '../config/database.js';
import Appointment from '../models/Appointment.model.js';
import {savedStaffAppointmentMeet,prepareStaffAppointmentMeet} from './staffAppointmentMeet.service.js';
let scanAfter=0;

const preparationCodes = new Set([
  'APPOINTMENT_MEET_BUSY', 'APPOINTMENT_MEET_NOT_ELIGIBLE', 'APPOINTMENT_MEET_ORGANIZER_UNAVAILABLE',
  'APPOINTMENT_MEET_CHANGED', 'GOOGLE_MEET_ACCESS_DENIED', 'GOOGLE_MEET_RATE_LIMITED',
  'GOOGLE_MEET_PREPARATION_FAILED'
]);

export function roomPreparationFailureReason(error) {
  if (preparationCodes.has(error?.code)) return error.code;
  if (error?.code === 'ER_QUERY_TIMEOUT' || error?.errno === 3024) return 'MYSQL_QUERY_TIMEOUT';
  if (error?.sqlState || error?.sqlMessage) return 'MYSQL_ERROR';
  return 'UNEXPECTED_ERROR';
}

// Bounded maintenance under the existing scheduling-worker gate. No invitations,
// attendance, clinical signatures or provider activation are changed here.
export async function prepareUpcomingAppointmentRooms({db=pool,appointments=Appointment,saved=savedStaffAppointmentMeet,prepare=prepareStaffAppointmentMeet,limit=4}={}){
  const [rows]=await db.execute(`SELECT a.id FROM appointments a
    WHERE a.video_room_mode='google_meet' AND a.status IN ('scheduled','confirmed','client_confirmed') AND a.start_at>UTC_TIMESTAMP()
      AND a.start_at<DATE_ADD(UTC_TIMESTAMP(),INTERVAL 14 DAY) AND a.id>?
    ORDER BY a.id LIMIT 100`,[scanAfter]);
  let prepared=0,failed=0,attempted=0;
  const failureReasons = {};
  for(const row of rows){
    if(attempted>=Math.min(Math.max(limit,1),4))break;
    scanAfter=Number(row.id);
    const appointment=await appointments.findById(row.id);if(!appointment)continue;
    try{
      // Recurring visits also adopt previously prepared appointment-only rooms.
      const {virtualRoomScope,appointmentVirtualRooms}=await import('./appointmentVirtualRoom.service.js');
      const scope=await virtualRoomScope(appointment,db);
      if(scope?.recurring && await appointmentVirtualRooms.read(appointment,db))continue;
      if(!scope?.recurring && await saved(appointment,db))continue;
      attempted++;await prepare(appointment);prepared++;
    } catch (error) {
      failed++;
      const reason = roomPreparationFailureReason(error);
      failureReasons[reason] = (failureReasons[reason] || 0) + 1;
    }
  }
  if(!rows.length || (rows.length<100 && scanAfter===Number(rows.at(-1)?.id)))scanAfter=0;
  return {attempted,prepared,failed,failureReasons};
}
