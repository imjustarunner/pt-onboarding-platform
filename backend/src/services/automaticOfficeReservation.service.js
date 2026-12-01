import pool from '../config/database.js';
import {parseUtcDate} from '../utils/officeEventDateTime.util.js';
import OfficeEvent from '../models/OfficeEvent.model.js';
const active="('scheduled','confirmed','client_confirmed')";
// A covering reservation supplies room_id/office_location_id. office_event_id is
// reserved for office-origin clinical records; assigning it would duplicate notes.
async function materializeExistingReservations(a,actorUserId,db) {
 const start=+parseUtcDate(a.start_at),end=+parseUtcDate(a.end_at);
 if(!Number.isFinite(start)||!Number.isFinite(end)||end<=start||end-start>12*3600000)return;
 const [offices]=a.physical_office_id?[[{id:a.physical_office_id}]]:await db.execute(`SELECT DISTINCT o.id FROM office_locations o
   JOIN office_location_agencies oa ON oa.office_location_id=o.id AND oa.agency_id=?
   WHERE o.is_active=1 AND o.physical_office_location_id IS NULL`,[a.agency_id]);
 const {agendaOfficeReservation}=await import('./auricwellAgendaOffice.service.js');
 for(const office of offices)for(let hour=Math.floor(start/3600000)*3600000;hour<end;hour+=3600000) {
  const stamp=value=>new Date(value).toISOString().slice(0,19).replace('T',' ');
  // Existing materialization validates approved standing assignments and their
  // effective days. This never requests/purchases a new reservation or room.
  await agendaOfficeReservation({actor:{id:actorUserId},row:{agencyId:Number(a.agency_id),providerId:Number(a.provider_user_id),
    officeLocationId:Number(office.id),timeZone:'America/Denver',startAt:stamp(hour),endAt:stamp(hour+3600000)},materialize:true});
 }
}
export function createAutomaticOfficeReservations({db=pool,materialize=materializeExistingReservations}={}) {
 async function read(executor,id,lock=false) {
  const [[row]]=await executor.execute(`SELECT a.id,a.agency_id,a.provider_user_id,a.start_at,a.end_at,a.status,a.modality,a.source,a.office_event_id,a.room_id,
    COALESCE(venue.physical_office_location_id,venue.id,o.physical_office_location_id,o.id) AS physical_office_id
    FROM appointments a JOIN agency_service_locations sl ON sl.id=a.service_location_id AND sl.agency_id=a.agency_id AND sl.is_active=1
    LEFT JOIN office_locations o ON o.id=sl.billing_office_location_id
    LEFT JOIN office_locations venue ON venue.id=a.office_location_id
    WHERE a.id=? AND sl.place_of_service='11' AND a.modality='IN_PERSON' AND a.status IN ${active}${lock?' FOR UPDATE OF a':''}`,[id]);
  return row;
 }
 async function choices(executor,a) {
  if(!a)return [];
  const [rows]=await executor.execute(`SELECT e.id,e.room_id,e.office_location_id,e.start_at,e.end_at,r.room_number,r.label,o.name AS office_name,o.timezone AS office_timezone FROM office_events e
    JOIN office_rooms r ON r.id=e.room_id AND r.location_id=e.office_location_id AND r.is_active=1
    JOIN office_locations o ON o.id=e.office_location_id AND o.is_active=1
    JOIN office_location_agencies oa ON oa.office_location_id=o.id AND oa.agency_id=?
    WHERE (? IS NULL OR e.office_location_id=?) AND COALESCE(e.booked_provider_id,e.assigned_provider_id)=?
      AND e.start_at<? AND e.end_at>? AND (e.status='BOOKED' OR (e.status='RELEASED' AND e.slot_state IN ('ASSIGNED_AVAILABLE','ASSIGNED_TEMPORARY')))
      AND COALESCE(e.slot_state,'') NOT IN ('COMPANY_HOLD','FORFEITED') AND e.client_id IS NULL
      AND e.clinical_session_id IS NULL AND e.note_context_id IS NULL AND e.billing_context_id IS NULL
      AND COALESCE(JSON_UNQUOTE(JSON_EXTRACT(e.session_context_json,'$.officeCancellationDisposition')),'')<>'release'
      AND COALESCE(JSON_UNQUOTE(JSON_EXTRACT(e.session_context_json,'$.roomOccupancy')),'')<>'vacant'
      AND (JSON_EXTRACT(e.session_context_json,'$.agencyId') IS NULL OR JSON_UNQUOTE(JSON_EXTRACT(e.session_context_json,'$.agencyId')) IN ('null',CAST(? AS CHAR)))
      AND NOT EXISTS(SELECT 1 FROM appointments used WHERE used.id<>? AND used.room_id=e.room_id AND used.start_at<? AND used.end_at>?
        AND used.status IN ('scheduled','confirmed','client_confirmed','in_progress'))
      AND NOT EXISTS(SELECT 1 FROM office_events occupied WHERE occupied.room_id=e.room_id AND occupied.id<>e.id
        AND occupied.client_id IS NOT NULL AND occupied.status='BOOKED' AND occupied.start_at<? AND occupied.end_at>?)
    ORDER BY e.room_id,e.id`,[a.agency_id,a.physical_office_id||null,a.physical_office_id||null,a.provider_user_id,a.end_at,a.start_at,a.agency_id,a.id,a.end_at,a.start_at,a.end_at,a.start_at]);
  const grouped=new Map();
  for(const row of rows){const key=Number(row.room_id);if(!grouped.has(key))grouped.set(key,[]);grouped.get(key).push(row);}
  const covered=[];
  for(const group of grouped.values()) {
   let cursor=+parseUtcDate(a.start_at);const end=+parseUtcDate(a.end_at),parts=[];
   for(const row of group.sort((x,y)=>+parseUtcDate(x.start_at)-+parseUtcDate(y.start_at)||Number(x.id)-Number(y.id))) {
    const from=+parseUtcDate(row.start_at),to=+parseUtcDate(row.end_at);
    if(from>cursor||to<=cursor)continue;
    parts.push(Number(row.id));cursor=Math.max(cursor,to);if(cursor>=end)break;
   }
   if(cursor>=end&&parts.length)covered.push({...group.find(row=>Number(row.id)===parts[0]),eventIds:parts});
  }
  return covered;
 }
 async function assign(id,actorUserId,expected={}) {
  if(!Number(actorUserId))return {linked:false,reason:'actor_required'};
  const original=await read(db,id);
  if(!original)return {linked:false,reason:'not_an_office_visit'};
  if((expected.agencyId&&Number(original.agency_id)!==Number(expected.agencyId))||(expected.providerId&&Number(original.provider_user_id)!==Number(expected.providerId)))return {linked:false,reason:'appointment_scope_changed'};
  if(String(original.source||'').startsWith('replacement_offer:'))return {linked:false,reason:'booking_workflow_managed'};
  if(original.office_event_id||original.room_id)return {linked:false,reason:'already_linked',roomId:Number(original.room_id)||null};
  let available=await choices(db,original);
  if(!available.length){await materialize(original,actorUserId,db);available=await choices(db,original);}
  if(expected.roomId)available=available.filter(row=>Number(row.room_id)===Number(expected.roomId)&&(!expected.officeLocationId||Number(row.office_location_id)===Number(expected.officeLocationId)));
  if(available.length!==1)return {linked:false,reason:available.length?'multiple_reserved_rooms':'no_covering_reservation'};
  const reservation=available[0],conn=await db.getConnection();let locked=false;
  const key=OfficeEvent.lockNameForSlot({roomId:Number(reservation.room_id)});
  try {
   const [[lock]]=await conn.execute('SELECT GET_LOCK(?,5) AS acquired',[key]);locked=Number(lock?.acquired)===1;
   if(!locked)return {linked:false,reason:'room_busy_retry'};
   await conn.beginTransaction();
   for(const eventId of [...reservation.eventIds].sort((a,b)=>a-b))await conn.execute('SELECT id FROM office_events WHERE id=? FOR UPDATE',[eventId]);
   const current=await read(conn,id,true);
   if(!current||current.office_event_id||current.room_id){await conn.rollback();return {linked:false,reason:'already_linked_or_changed'};}
   if(Number(current.agency_id)!==Number(original.agency_id)||Number(current.provider_user_id)!==Number(original.provider_user_id)||Number(current.physical_office_id)!==Number(original.physical_office_id)||+parseUtcDate(current.start_at)!==+parseUtcDate(original.start_at)||+parseUtcDate(current.end_at)!==+parseUtcDate(original.end_at)){await conn.rollback();return {linked:false,reason:'appointment_changed'};}
   // Lock the parent reservation, then recheck ownership, boundaries and room use.
   const confirmed=(await choices(conn,current)).filter(row=>!expected.roomId||Number(row.room_id)===Number(expected.roomId));
   if(confirmed.length!==1||JSON.stringify(confirmed[0].eventIds)!==JSON.stringify(reservation.eventIds)){await conn.rollback();return {linked:false,reason:'reservation_changed'};}
   const [changed]=await conn.execute('UPDATE appointments SET office_location_id=?,room_id=? WHERE id=? AND office_event_id IS NULL AND room_id IS NULL',
    [reservation.office_location_id,reservation.room_id,id]);
   if(!changed.affectedRows){await conn.rollback();return {linked:false,reason:'appointment_changed'};}
   await conn.execute(`INSERT INTO appointment_communications(appointment_id,agency_id,direction,channel,kind,body_preview,metadata_json,created_by_user_id)
     VALUES(?,?,'system','in_app','office_reservation_link','Matching reserved office linked automatically.',?,?)`,
    [id,current.agency_id,JSON.stringify({officeEventId:Number(reservation.id),officeEventIds:reservation.eventIds,roomId:Number(reservation.room_id),automatic:true}),actorUserId]);
   await conn.commit();return {linked:true,officeLocationId:Number(reservation.office_location_id),roomId:Number(reservation.room_id),officeEventId:Number(reservation.id)};
  }catch(error){await conn.rollback();throw error;}finally{try{if(locked)await conn.execute('SELECT RELEASE_LOCK(?)',[key]);}finally{conn.release();}}
 }
 async function reconcile({actor,input,authorize}) {
  const agencyId=Number(input.agencyId),providerId=Number(input.providerId);
  await authorize({actor,agencyId,providerId});
  if(input.confirm!==true)throw Object.assign(new Error('Confirm linking existing sessions to their matching reserved offices.'),{status:400});
  const afterId=Number(input.afterId||0);
  if(!Number.isSafeInteger(afterId)||afterId<0)throw Object.assign(new Error('Choose a valid repair cursor.'),{status:400});
  const [rows]=await db.execute(`SELECT a.id FROM appointments a JOIN agency_service_locations sl ON sl.id=a.service_location_id AND sl.agency_id=a.agency_id
    WHERE a.agency_id=? AND a.provider_user_id=? AND a.id>? AND a.status IN ${active}
      AND a.modality='IN_PERSON' AND sl.place_of_service='11' AND a.room_id IS NULL AND a.office_event_id IS NULL
      AND a.start_at>=UTC_TIMESTAMP()-INTERVAL 1 DAY AND a.start_at<UTC_TIMESTAMP()+INTERVAL 366 DAY ORDER BY a.id LIMIT 11`,[agencyId,providerId,afterId]);
  const results=[],started=Date.now();
  for(const row of rows.slice(0,10)) {
   if(results.length&&Date.now()-started>=15000)break;
   results.push({id:Number(row.id),...await assign(row.id,actor.id,{agencyId,providerId})});
  }
  const cursor=results.at(-1)?.id||afterId;
  return {checked:results.length,linked:results.filter(row=>row.linked).length,results,hasMore:rows.some(row=>Number(row.id)>cursor),afterId:cursor};
 }
 async function available(id,{actorUserId,generate=false}={}) {
  const appointment=await read(db,id);if(!appointment)return [];
  let rows=await choices(db,appointment);
  if(!rows.length&&generate&&actorUserId){await materialize(appointment,actorUserId,db);rows=await choices(db,appointment);}
  return rows.map(row=>({id:Number(row.id),eventIds:row.eventIds,roomId:Number(row.room_id),officeLocationId:Number(row.office_location_id),
    timeZone:row.office_timezone||'America/Denver',label:`${row.office_name || 'Office'} · ${row.label || `Office #${row.room_number || row.room_id}`}`}));
 }
 return {assign,reconcile,available};
}
export const automaticOfficeReservations=createAutomaticOfficeReservations();
