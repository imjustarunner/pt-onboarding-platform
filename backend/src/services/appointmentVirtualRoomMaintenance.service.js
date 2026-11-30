import pool from '../config/database.js';
import Appointment from '../models/Appointment.model.js';
import {savedStaffAppointmentMeet,prepareStaffAppointmentMeet} from './staffAppointmentMeet.service.js';
let scanAfter=0;
// Bounded maintenance under the existing scheduling-worker gate. No invitations,
// attendance, clinical signatures or provider activation are changed here.
export async function prepareUpcomingAppointmentRooms({db=pool,appointments=Appointment,saved=savedStaffAppointmentMeet,prepare=prepareStaffAppointmentMeet,limit=4}={}){
  const [rows]=await db.execute(`SELECT a.id FROM appointments a
    WHERE a.video_room_mode='google_meet' AND a.status IN ('scheduled','confirmed','client_confirmed') AND a.start_at>UTC_TIMESTAMP()
      AND a.start_at<DATE_ADD(UTC_TIMESTAMP(),INTERVAL 14 DAY) AND a.id>?
    ORDER BY a.id LIMIT 100`,[scanAfter]);
  let prepared=0,failed=0,attempted=0;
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
    }catch{failed++;}
  }
  if(!rows.length || (rows.length<100 && scanAfter===Number(rows.at(-1)?.id)))scanAfter=0;
  return {attempted,prepared,failed};
}
