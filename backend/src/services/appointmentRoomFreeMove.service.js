import {parseUtcDate} from '../utils/officeEventDateTime.util.js';
import {utcDateToZonedYmd} from '../utils/zonedWallTime.util.js';
const object=value=>typeof value==='string'?JSON.parse(value):value||{};
// Called in the appointment row transaction after detaching its physical link.
// The old occurrence remains evidence. Only its patient-specific plan position
// is skipped; a provider's general recurring office availability is retained.
export async function releaseMovedAppointmentOffice(db,appointmentId,officeEventId) {
 const [[office]]=await db.execute(`SELECT e.id,e.booking_plan_id,e.start_at,l.timezone
   FROM office_events e JOIN office_locations l ON l.id=e.office_location_id WHERE e.id=? FOR UPDATE`,[officeEventId]);
 if(!office)return;
 const [[shared]]=await db.execute(`SELECT 1 AS shared FROM appointments WHERE office_event_id=? LIMIT 1`,[officeEventId]);
 const [[otherClient]]=await db.execute(`SELECT 1 AS otherClient FROM office_event_clients oc WHERE oc.office_event_id=?
   AND oc.client_id NOT IN (SELECT client_id FROM appointment_participants WHERE appointment_id=?) LIMIT 1`,[officeEventId,appointmentId]);
 if(shared || otherClient)return;
 if(office.booking_plan_id){
  const [[plan]]=await db.execute('SELECT session_context_json,skipped_dates_json FROM office_booking_plans WHERE id=? FOR UPDATE',[office.booking_plan_id]);
  const clientId=Number(object(plan?.session_context_json).clientId);
  const [[participant]]=clientId?await db.execute('SELECT 1 AS owned FROM appointment_participants WHERE appointment_id=? AND client_id=? LIMIT 1',[appointmentId,clientId]):[[]];
  if(participant){
   const skips=typeof plan.skipped_dates_json==='string'?JSON.parse(plan.skipped_dates_json):plan.skipped_dates_json||[];
   const date=utcDateToZonedYmd(parseUtcDate(office.start_at),office.timezone||'America/Denver');
   if(!skips.includes(date))await db.execute('UPDATE office_booking_plans SET skipped_dates_json=?,updated_at=CURRENT_TIMESTAMP WHERE id=?',[JSON.stringify([...skips,date].sort()),office.booking_plan_id]);
  }
 }
 await db.execute(`UPDATE office_events SET status='CANCELLED',slot_state=NULL,
   session_context_json=JSON_SET(COALESCE(session_context_json,JSON_OBJECT()),'$.appointmentMoveDetached',true,'$.detachedAppointmentId',?),updated_at=CURRENT_TIMESTAMP WHERE id=?`,[appointmentId,officeEventId]);
}
