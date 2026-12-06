import pool from '../config/database.js';
import {resolveAppointmentServiceSetting} from './appointmentServiceSetting.service.js';
import {computeCurrentSchoolYearLabel} from '../utils/schoolYear.js';
import {utcToZonedMysqlWall,parseUtcDate} from '../utils/officeEventDateTime.util.js';

export function schoolAttendanceYear(asOf,zone='America/Denver') {
  const local=utcToZonedMysqlWall(parseUtcDate(asOf),zone).slice(0,10);
  return computeCurrentSchoolYearLabel(new Date(`${local}T12:00:00`));
}
export async function schoolAttendanceSummary({agencyId,clientId,asOf=new Date(),timeZone='America/Denver'},db=pool) {
  const year=schoolAttendanceYear(asOf,timeZone);
  const [rows]=await db.execute('SELECT appointment_id AS appointmentId,event_kind AS eventKind FROM school_session_attendance_events WHERE agency_id=? AND client_id=? AND school_year=? ORDER BY id',[agencyId,clientId,year]);
  return {year,count:rows.length,limit:3,visits:rows,school:true,
    message:rows.length>=3?'The care team will review attendance and discuss next steps. No automatic waitlist change has been made.':rows.length===2?'Two of three missed or late-canceled school sessions. Contact your care team if you need help attending.':`${rows.length} of 3 missed or late-canceled school sessions this school year.`};
}
export async function recordSchoolSessionAttendance({appointment,clientId,eventKind,canceledAt},db=pool) {
  if(!clientId||!['late_cancel','no_show'].includes(eventKind)||!(await resolveAppointmentServiceSetting(appointment))?.isSchool)return null;
  const hours=(+parseUtcDate(appointment.startAt)-+parseUtcDate(canceledAt))/3600000;
  if(eventKind==='late_cancel'&&(!Number.isFinite(hours)||hours>=24))return null;
  const year=schoolAttendanceYear(appointment.startAt,appointment.sourceTimezone);
  const conn=await db.getConnection();
  try {
    await conn.beginTransaction();
    await conn.execute('SELECT id FROM clients WHERE id=? AND agency_id=? FOR UPDATE',[clientId,appointment.agencyId]);
    const [insert]=await conn.execute(`INSERT IGNORE INTO school_session_attendance_events
      (agency_id,client_id,appointment_id,school_year,event_kind) VALUES (?,?,?,?,?)`,[appointment.agencyId,clientId,appointment.id,year,eventKind]);
    const summary=await schoolAttendanceSummary({agencyId:appointment.agencyId,clientId,asOf:appointment.startAt,timeZone:appointment.sourceTimezone},conn);
    if(insert.affectedRows && summary.count>=2 && appointment.providerUserId)await conn.execute(`INSERT INTO notifications
      (type,severity,title,message,user_id,agency_id,related_entity_type,related_entity_id,actor_source)
      VALUES ('client_appointment_reply',?,'School attendance review',?, ?,?,'appointment',?,'system')`,
    [summary.count>=3?'warning':'info',`${summary.count} of 3 school attendance events for client #${clientId}, school year ${year}. ${summary.message}`,appointment.providerUserId,appointment.agencyId,appointment.id]);
    await conn.commit();return summary;
  }catch(error){await conn.rollback();throw error;}finally{conn.release();}
}
